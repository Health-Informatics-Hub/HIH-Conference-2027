"""Local-only operations console; no real applicant accounts are admin accounts."""
import getpass
import hashlib
import hmac
import re
import secrets
import time
from contextlib import closing
from datetime import datetime, timezone
from http.cookies import CookieError, SimpleCookie

SCHEMA = """
CREATE TABLE IF NOT EXISTS admin_credential (
 id INTEGER PRIMARY KEY CHECK(id=1), salt TEXT NOT NULL, digest TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_sessions (
 digest TEXT PRIMARY KEY, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_gate (
 id INTEGER PRIMARY KEY CHECK(id=1), window_start INTEGER NOT NULL, attempts INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_attendee_review (
 reference TEXT PRIMARY KEY REFERENCES payment_evidence(registration_id),
 state TEXT NOT NULL CHECK(state IN ('confirmed','needs_follow_up')),
 note TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_entry_review (
 reference TEXT PRIMARY KEY REFERENCES presentation_submissions(reference),
 state TEXT NOT NULL CHECK(state IN ('shortlisted','not_selected','needs_follow_up')),
 note TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_audit (
 event_id INTEGER PRIMARY KEY, kind TEXT NOT NULL, reference TEXT NOT NULL,
 state TEXT NOT NULL, note TEXT NOT NULL, changed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS admin_audit_ref ON admin_audit(kind,reference,event_id DESC);
CREATE INDEX IF NOT EXISTS admin_attendee_queue ON registrations(created_at DESC,id);
CREATE INDEX IF NOT EXISTS admin_entry_queue ON presentation_submissions(created_at DESC,reference);
"""
COOKIE = "hih_local_admin"
SESSION_SECONDS = 3600
TABLES = {"attendees":"admin_attendee_review","entries":"admin_entry_review"}
STATES = {"attendees":("confirmed","needs_follow_up"),
          "entries":("shortlisted","not_selected","needs_follow_up")}
QUERY = {
    "attendees": """
        SELECT r.id AS reference,r.created_at,r.first_name||' '||r.last_name AS name,
               r.email,r.affiliation,r.pass_type AS track,r.category,r.fee_draft,
               p.transfer_bangkok,p.received_at, s.updated_at,
               COALESCE(s.state,CASE WHEN p.received_at IS NULL THEN 'awaiting_payment'
                        ELSE 'pending_review' END) AS state
        FROM registrations r LEFT JOIN payment_evidence p ON p.registration_id=r.id
        LEFT JOIN admin_attendee_review s ON s.reference=r.id""",
    "entries": """
        SELECT r.reference,r.created_at,r.presenter AS name,r.email,r.affiliation,
               r.track,r.title,r.method,d.category,d.country,s.updated_at,COALESCE(s.state,'pending_review') AS state
        FROM presentation_submissions r LEFT JOIN admin_entry_review s ON s.reference=r.reference
        LEFT JOIN presentation_applicant_details d ON d.reference=r.reference""",
}

class AdminError(ValueError):
    def __init__(self,status,message):
        super().__init__(message)
        self.status=status

def stamp():
    return datetime.now(timezone.utc).isoformat(timespec="microseconds")

def password_hash(password,salt):
    return hashlib.pbkdf2_hmac("sha256",password.encode("utf-8"),bytes.fromhex(salt),600000).hex()

def digest(token):
    return hashlib.sha256(token.encode("ascii")).hexdigest()

def configure(open_db,path):
    pwd=getpass.getpass("New local admin password (at least 14 characters): ")
    if not 14<=len(pwd)<=256 or pwd != getpass.getpass("Confirm password: "):
        raise SystemExit("Passwords did not match or length is outside 14–256 characters.")
    salt=secrets.token_hex(24)
    with closing(open_db(path)) as db, db:
        db.execute("INSERT OR REPLACE INTO admin_credential VALUES (1,?,?)",(salt,password_hash(pwd,salt)))
        db.execute("DELETE FROM admin_sessions")
        db.execute("DELETE FROM admin_gate")
    print("Admin password saved. Existing admin sessions signed out.")

def token_from(headers):
    jar=SimpleCookie()
    try: jar.load(headers.get("Cookie",""))
    except CookieError: return None
    token=jar.get(COOKIE)
    return digest(token.value) if token and re.fullmatch(r"[A-Za-z0-9_-]{43}",token.value) else None

def dispatch(db,headers,action,raw):
    if not isinstance(raw,dict):
        raise AdminError(400,"Invalid request.")
    now=int(time.time())
    token=token_from(headers)
    if action=="login":
        pwd=raw.get("password")
        if not isinstance(pwd,str) or not 0<len(pwd)<=256:
            raise AdminError(400,"Enter your admin password.")
        credential=db.execute("SELECT salt,digest FROM admin_credential WHERE id=1").fetchone()
        if not credential:
            raise AdminError(403,"Set a local admin password first with python -B server.py admin-setup.")
        with db:
            db.execute("BEGIN IMMEDIATE")
            gate=db.execute("SELECT window_start,attempts FROM admin_gate WHERE id=1").fetchone()
            if gate and now-gate["window_start"]<300 and gate["attempts"]>=8:
                raise AdminError(429,"Too many attempts. Try again in a few minutes.")
            if gate and now-gate["window_start"]<300:
                db.execute("UPDATE admin_gate SET attempts=attempts+1 WHERE id=1")
            else:
                db.execute("INSERT OR REPLACE INTO admin_gate VALUES (1,?,1)",(now,))
        if not hmac.compare_digest(password_hash(pwd,credential["salt"]),credential["digest"]):
            raise AdminError(401,"Incorrect admin password.")
        session=secrets.token_urlsafe(32)
        with db:
            db.execute("BEGIN IMMEDIATE")
            current=db.execute("SELECT digest FROM admin_credential WHERE id=1").fetchone()
            if not current or not hmac.compare_digest(current[0],credential["digest"]):
                raise AdminError(401,"The admin password changed. Sign in again.")
            db.execute("DELETE FROM admin_gate")
            db.execute("DELETE FROM admin_sessions WHERE expires_at<=? OR digest=?",(now,token))
            db.execute("INSERT INTO admin_sessions VALUES (?,?)",(digest(session),now+SESSION_SECONDS))
        return {"signed_in":True}, f"{COOKIE}={session}; Path=/api/admin/; HttpOnly; SameSite=Strict; Max-Age={SESSION_SECONDS}"
    signed=bool(token and db.execute("SELECT 1 FROM admin_sessions WHERE digest=? AND expires_at>?",(token,now)).fetchone())
    if action=="session":
        return {"signed_in":signed,"configured":bool(db.execute("SELECT 1 FROM admin_credential").fetchone())},None
    if not signed:
        raise AdminError(401,"Sign in as an administrator to continue.")
    if action=="logout":
        with db: db.execute("DELETE FROM admin_sessions WHERE digest=?",(token,))
        return {"signed_in":False}, f"{COOKIE}=; Path=/api/admin/; HttpOnly; SameSite=Strict; Max-Age=0"
    kind=raw.get("kind")
    if not isinstance(kind,str) or kind not in QUERY:
        raise AdminError(400,"Unknown queue.")
    query=QUERY[kind]
    if action in {"queue","export"}:
        search=raw.get("search",""); state=raw.get("state",""); page=raw.get("page",1)
        if (not isinstance(search,str) or len(search)>160 or not isinstance(state,str)
             or state not in ("","awaiting_payment","pending_review",*STATES[kind])
             or type(page) is not int or not 1<=page<=1000000):
            raise AdminError(400,"Invalid search or filter.")
        where=[]; params=[]
        if state:
            where.append("state=?"); params.append(state)
        if search.strip():
            fields=("reference","name","email","affiliation","title") if kind=="entries" else ("reference","name","email","affiliation")
            where.append("("+" OR ".join("instr(lower("+f+"),lower(?))>0" for f in fields)+")")
            params.extend([search.strip()]*len(fields))
        filtered="SELECT * FROM ("+query+")"+(" WHERE "+" AND ".join(where) if where else "")
        if action=="export":
            with db:
                result=db.execute(filtered+" ORDER BY created_at DESC,reference LIMIT 10001",params)
                headers=[item[0] for item in result.description]
                rows=result.fetchall()
                if len(rows)>10000:
                    raise AdminError(413,"Narrow the filters to export at most 10,000 records.")
                db.execute("INSERT INTO admin_audit(kind,reference,state,note,changed_at) VALUES (?,?,?,?,?)",
                           (kind,"*","exported",f"{len(rows)} records",stamp()))
            return (headers,rows),None
        with db:
            db.execute("BEGIN")
            counts={r["state"]:r["total"] for r in db.execute("SELECT state,COUNT(*) AS total FROM ("+query+") GROUP BY state")}
            total=db.execute("SELECT COUNT(*) FROM ("+filtered+")",params).fetchone()[0]
            page=min(page,max(1,(total+24)//25))
            rows=db.execute(filtered+" ORDER BY created_at DESC,reference LIMIT 25 OFFSET ?",(*params,(page-1)*25))
            return {"counts":counts,"total":total,"page":page,"rows":[dict(r) for r in rows]},None
    ref=raw.get("reference")
    if not isinstance(ref,str) or not re.fullmatch(r"(?:HIH|EP|3MT)-[A-F0-9]{12}",ref):
        raise AdminError(400,"Invalid reference.")
    row=db.execute("SELECT * FROM ("+query+") WHERE reference=?",(ref,)).fetchone()
    if not row: raise AdminError(404,"Record not found.")
    if action=="detail":
        table=TABLES[kind]
        current=db.execute(f"SELECT note,updated_at FROM {table} WHERE reference=?",(ref,)).fetchone()
        if kind=="entries":
            extra=db.execute("""SELECT p.abstract,p.coauthors,p.keywords,p.filename,p.material_url,d.phone,d.job_title,s.badge_name,s.receipt_requested
                FROM presentation_submissions p LEFT JOIN presentation_applicant_details d ON d.reference=p.reference
                LEFT JOIN presentation_support s ON s.reference=p.reference WHERE p.reference=?""",(ref,)).fetchone()
        else:
            extra=db.execute("SELECT phone,badge_name,job_title,country,receipt_requested FROM registrations WHERE id=?",(ref,)).fetchone()
        audit=db.execute("SELECT state,note,changed_at FROM admin_audit WHERE kind=? AND reference=? AND state NOT IN ('downloaded') ORDER BY event_id DESC LIMIT 20",(kind,ref))
        return {"record":dict(row)|dict(extra),"note":current["note"] if current else "",
                "version":current["updated_at"] if current else None,"history":[dict(r) for r in audit]},None
    if action=="review":
        state=raw.get("state"); note=raw.get("note",""); version=raw.get("version")
        if (state not in STATES[kind] or not isinstance(note,str) or len(note)>1000
                or (state in ("needs_follow_up","not_selected") and not note.strip())):
            raise AdminError(400,"Choose a decision. Follow-up and not selected require a note.")
        if kind=="attendees" and row["received_at"] is None:
            raise AdminError(409,"No payment evidence has been uploaded.")
        table=TABLES[kind]
        with db:
            db.execute("BEGIN IMMEDIATE")
            current=db.execute(f"SELECT updated_at FROM {table} WHERE reference=?",(ref,)).fetchone()
            if (current[0] if current else None)!=version:
                raise AdminError(409,"Another session changed this record. Reopen it before saving.")
            changed=stamp()
            db.execute(f"""INSERT INTO {table} VALUES (?,?,?,?) ON CONFLICT(reference)
                        DO UPDATE SET state=excluded.state,note=excluded.note,updated_at=excluded.updated_at""",
                       (ref,state,note.strip(),changed))
            db.execute("INSERT INTO admin_audit(kind,reference,state,note,changed_at) VALUES (?,?,?,?,?)",
                       (kind,ref,state,note.strip(),changed))
        return {"saved":True},None
    if action=="download":
        if kind=="attendees":
            file=db.execute("SELECT mime_type,file_content FROM payment_evidence WHERE registration_id=?",(ref,)).fetchone()
        else:
            file=db.execute("SELECT mime_type,file_content FROM presentation_submissions WHERE reference=?",(ref,)).fetchone()
        if not file or not file["file_content"]:
            raise AdminError(404,"No attachment is available.")
        ext={"application/pdf":"pdf","image/png":"png","image/jpeg":"jpg",
             "application/vnd.openxmlformats-officedocument.presentationml.presentation":"pptx"}.get(file["mime_type"],"bin")
        with db:
            db.execute("INSERT INTO admin_audit(kind,reference,state,note,changed_at) VALUES (?,?,?,?,?)",
                       (kind,ref,"downloaded","",stamp()))
        return (ref+"."+ext,file["file_content"]),None
    raise AdminError(404,"Unknown operation.")
