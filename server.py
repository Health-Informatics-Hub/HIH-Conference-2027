#!/usr/bin/env python3
"""HIH 2027 local registration prototype. Run on loopback only."""
import argparse
import admin_console
import base64
import binascii
import hashlib
import csv
import json
import io
import zipfile
import os
from contextlib import closing
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path, PurePosixPath
import re
import secrets
import sqlite3
import time
from http.cookies import CookieError, SimpleCookie
from urllib.parse import urlsplit, unquote

ROOT = Path(__file__).resolve().parent
DATA = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "HIHConference2027"
DB = DATA / "registrations.sqlite3"
RATES = {
    "workshop": {"government": 5000, "private": 6000, "student": 3000},
    "conference": {"government": 5000, "private": 6000, "student": 2000},
    "both": {"government": 9000, "private": 11000, "student": 4000},
}
NOTICE = "local-preview-v2"
SCHEMA = """
CREATE TABLE IF NOT EXISTS registrations (
 id TEXT PRIMARY KEY, created_at TEXT NOT NULL,
 first_name TEXT NOT NULL, last_name TEXT NOT NULL, badge_name TEXT,
 email TEXT NOT NULL UNIQUE, phone TEXT, affiliation TEXT NOT NULL, job_title TEXT,
 country TEXT, locale TEXT NOT NULL CHECK (locale IN ('th','en')),
 category TEXT NOT NULL CHECK (category IN ('government','private','student')),
 pass_type TEXT NOT NULL CHECK (pass_type IN ('workshop','conference','both')),
 fee_draft INTEGER NOT NULL CHECK (fee_draft >= 0),
 participation TEXT NOT NULL CHECK (participation IN ('attendee','presenter')),
 abstract_reference TEXT, workshop_level TEXT,
 receipt_requested INTEGER NOT NULL CHECK (receipt_requested IN (0,1)),
 notice_version TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'local_unpaid' CHECK (status = 'local_unpaid')
);
CREATE TABLE IF NOT EXISTS event_support (
 registration_id TEXT PRIMARY KEY REFERENCES registrations(id) ON DELETE CASCADE,
 meal_preference TEXT, allergen TEXT, dietary_other TEXT, access_support TEXT,
 sensitive_consent_at TEXT
);

CREATE TABLE IF NOT EXISTS resume_access (
 registration_id TEXT PRIMARY KEY REFERENCES registrations(id) ON DELETE CASCADE,
 token_digest TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS payment_evidence (
 registration_id TEXT PRIMARY KEY REFERENCES registrations(id) ON DELETE CASCADE,
 received_at TEXT NOT NULL, transfer_bangkok TEXT NOT NULL,
 mime_type TEXT NOT NULL, file_content BLOB NOT NULL
);

"""
PUBLIC = {"index.html","register.html","styles.css","registration.css","application.css",
          "app.js","program.js","i18n.js","packages.js","abstract-example.txt","submit.html","submission.css","submission.js","admin.html","admin.css","admin.js","hih-cards.css","field-help.js","field-help.css","demo-api.js","demo.css"}
ASSETS = {".html",".css",".js",".png",".jpg",".jpeg",".webp",".svg",".woff2",".mp4",".ico",".txt"}
FIELDS = {"first_name":90,"last_name":90,"badge_name":100,"email":160,"phone":40,
          "affiliation":180,"job_title":100,"country":80,"abstract_reference":40,
          "allergen":240,"dietary_other":160,"access_support":260}
ENUM = {"locale":{"th","en"},"participation":{"attendee","presenter"},
        "workshop_level":{"beginner","intermediate","advanced"},
        "meal_preference":{"standard","vegetarian","vegan","halal","other"}}
class Invalid(ValueError):
    pass

def db_open(path):
    db = sqlite3.connect(path, timeout=5)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    return db

def init(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with closing(db_open(path)) as db:
        db.execute("PRAGMA journal_mode=WAL")
        db.executescript(SCHEMA + AUTH_SQL + PRESENTATION_SCHEMA + admin_console.SCHEMA)

def sanitise(raw):
    if not isinstance(raw, dict):
        raise Invalid("bad_request")
    clean = {}
    for name, limit in FIELDS.items():
        value = raw.get(name, "")
        if not isinstance(value, str) or len(value) > limit or any(ord(c)<32 and not (name in {'allergen','dietary_other','access_support'} and c in '\r\n') for c in value):
            raise Invalid("invalid_fields")
        clean[name] = value.strip() or None
    if any(not clean[k] for k in ("first_name","last_name","affiliation","email","phone","country")):
        raise Invalid("required_fields")
    email = clean["email"]
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise Invalid("invalid_email")
    clean["email"] = email.casefold()
    for name, values in ENUM.items():
        v = raw.get(name) or None
        if v is not None and (not isinstance(v,str) or v not in values):
            raise Invalid("invalid_fields")
        clean[name] = v
    for name, allowed in (("pass_type",RATES),("category",RATES["both"])):
        v = raw.get(name)
        if not isinstance(v,str) or v not in allowed:
            raise Invalid("invalid_pass")
        clean[name] = v
    if raw.get("notice_ack") is not True or not clean["locale"] or not clean["participation"]:
        raise Invalid("required_fields")
    if clean["pass_type"] == "workshop" and clean["participation"] == "presenter":
        raise Invalid("invalid_pass")
    if clean["participation"] != "presenter":
        clean["abstract_reference"] = None
    if clean["pass_type"] == "conference":
        clean["workshop_level"] = None
    if clean["meal_preference"] != "other":
        clean["dietary_other"] = None
    support = any(clean[k] for k in ("allergen","access_support"))
    if support and raw.get("sensitive_consent") is not True:
        raise Invalid("support_consent_required")
    clean["receipt_requested"] = int(raw.get("receipt_requested") is True)
    clean["fee_draft"] = RATES[clean["pass_type"]][clean["category"]]
    clean["notice_version"] = NOTICE
    return clean, support

def create(reg_path, raw, owner=None):
    """Save a registration. A signed-in owner may revise their own registration until payment evidence exists."""
    clean, support = sanitise(raw)
    ref = "HIH-" + secrets.token_hex(6).upper()
    secret = secrets.token_urlsafe(32)
    stamp = datetime.now(timezone.utc).isoformat(timespec="seconds")
    keys = ("first_name","last_name","badge_name","email","phone","affiliation","job_title",
            "country","locale","category","pass_type","fee_draft","participation",
            "abstract_reference","workshop_level","receipt_requested","notice_version")
    with closing(db_open(reg_path)) as db, db:
        if owner:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("""SELECT r.id, p.registration_id AS has_receipt FROM registrations r
              LEFT JOIN payment_evidence p ON p.registration_id=r.id WHERE r.email=?""", (owner,)).fetchone()
            if row:
                if row["has_receipt"]:
                    raise Invalid("edit_locked")
                ref = row["id"]
                db.execute("UPDATE registrations SET "+",".join(k+"=?" for k in keys)+" WHERE id=?",
                           (*(clean[k] for k in keys), ref))
                db.execute("DELETE FROM event_support WHERE registration_id=?", (ref,))
                logistics = tuple(clean[k] for k in ("meal_preference","allergen","dietary_other","access_support"))
                if any(logistics):
                    db.execute("INSERT INTO event_support VALUES (?,?,?,?,?,?)",
                               (ref,*logistics,stamp if support else None))
                return {"reference":ref,"updated":True,"status":"awaiting_payment","pass_type":clean["pass_type"],"fee_draft":clean["fee_draft"]}
        db.execute("INSERT INTO registrations(id,created_at,"+",".join(keys)+") VALUES ("+
                   ",".join("?" for _ in range(len(keys)+2))+")",
                   (ref,stamp,*(clean[k] for k in keys)))
        db.execute("INSERT INTO resume_access VALUES (?,?)",(ref,token_digest(secret)))
        logistics = tuple(clean[k] for k in ("meal_preference","allergen","dietary_other","access_support"))
        if any(logistics):
            db.execute("INSERT INTO event_support VALUES (?,?,?,?,?,?)",
                       (ref,*logistics,stamp if support else None))
    return {"reference":ref,"resume_key":secret,"status":"awaiting_payment","pass_type":clean["pass_type"],"fee_draft":clean["fee_draft"]}


RECEIPT_LIMIT = 5 * 1024 * 1024

def token_digest(token):
    return hashlib.sha256(token.encode("ascii")).hexdigest()

def payment_request(path, raw, upload=False, authed_email=None):
    if not isinstance(raw, dict):
        raise Invalid("bad_request")
    ref, token = raw.get("reference"), raw.get("resume_key")
    scoped = bool(authed_email and not token)
    if not isinstance(ref, str) or not re.fullmatch(r"HIH-[A-F0-9]{12}", ref) or (not scoped and (not isinstance(token,str) or not TOKEN_SHAPE.fullmatch(token))):
        raise Invalid("invalid_resume")
    with closing(db_open(path)) as db, db:
        row = db.execute("""SELECT r.email, r.pass_type, r.fee_draft, a.token_digest, p.received_at
          FROM registrations r JOIN resume_access a ON a.registration_id=r.id
          LEFT JOIN payment_evidence p ON p.registration_id=r.id WHERE r.id=?""", (ref,)).fetchone()
        expected = row["token_digest"] if row else "0"*64
        allowed = bool(row and row["email"]==authed_email) if scoped else secrets.compare_digest(expected,token_digest(token))
        if not allowed or not row:
            raise Invalid("invalid_resume")
        stamp = row["received_at"]
        if upload:
            if stamp:
                raise Invalid("evidence_exists")
            encoded = raw.get("attachment")
            if not isinstance(encoded, str) or len(encoded) > 4 * ((RECEIPT_LIMIT + 2) // 3):
                raise Invalid("invalid_evidence")
            try:
                file = base64.b64decode(encoded, validate=True)
            except (ValueError, binascii.Error):
                raise Invalid("invalid_evidence") from None
            mime = ("application/pdf" if re.match(rb"%PDF-\d\.\d",file) else
                    "image/png" if file.startswith(b"\x89PNG\r\n\x1a\n") and file[12:16]==b"IHDR" else
                    "image/jpeg" if file.startswith(b"\xff\xd8\xff") and file.endswith(b"\xff\xd9") else "")
            if not mime or len(file) < 24 or len(file) > RECEIPT_LIMIT:
                raise Invalid("invalid_evidence")
            transfer = raw.get("transferred_at")
            if not isinstance(transfer, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}", transfer):
                raise Invalid("invalid_transfer_time")
            try:
                datetime.fromisoformat(transfer)
            except ValueError:
                raise Invalid("invalid_transfer_time") from None
            if raw.get("sample_ack") is not True:
                raise Invalid("required_fields")
            stamp = datetime.now(timezone.utc).isoformat(timespec="seconds")
            changed = db.execute("""INSERT INTO payment_evidence
              (registration_id,received_at,transfer_bangkok,mime_type,file_content)
              VALUES (?,?,?,?,?) ON CONFLICT(registration_id) DO NOTHING""",
              (ref, stamp, transfer, mime, file)).rowcount
            if not changed:
                raise Invalid("evidence_exists")
        return {"reference":ref, "pass_type":row["pass_type"], "fee_draft":row["fee_draft"],
                "status":"pending_review" if stamp else "awaiting_payment",
                "received_at":stamp}



AUTH_SQL = """
CREATE TABLE IF NOT EXISTS email_demo_tokens (
 digest TEXT PRIMARY KEY, email TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS email_demo_sessions (
 digest TEXT PRIMARY KEY, email TEXT NOT NULL, expires_at INTEGER NOT NULL
);
"""
TOKEN_SHAPE = re.compile(r"[A-Za-z0-9_-]{43}")
DEMO_COOKIE = "hih_demo_session"
DEMO_EMAIL = re.compile(r"[a-z0-9._%+\-]{1,90}@[a-z0-9.\-]{1,60}\.invalid")

def demo_session(path, cookie_header):
    cookies=SimpleCookie()
    try:
        cookies.load(cookie_header)
    except CookieError:
        return None
    found=cookies.get(DEMO_COOKIE)
    if not found or not TOKEN_SHAPE.fullmatch(found.value):
        return None
    with closing(db_open(path)) as db:
        row=db.execute("SELECT email FROM email_demo_sessions WHERE digest=? AND expires_at>?",
                       (token_digest(found.value),int(time.time()))).fetchone()
    return (row["email"],found.value) if row else None

def demo_start(path, raw):
    email=raw.get("email","") if isinstance(raw,dict) else ""
    email=email.strip().lower() if isinstance(email,str) else ""
    if not DEMO_EMAIL.fullmatch(email):
        raise Invalid("demo_email_only")
    now=int(time.time())
    secret=secrets.token_urlsafe(32)
    with closing(db_open(path)) as db, db:
        db.execute("DELETE FROM email_demo_tokens WHERE expires_at<=? OR email=?",(now,email))
        db.execute("DELETE FROM email_demo_sessions WHERE expires_at<=?",(now,))
        db.execute("INSERT INTO email_demo_tokens VALUES (?,?,?)",(token_digest(secret),email,now+600))
    return {"demo_token":secret}

def demo_verify(path, raw):
    token=raw.get("token") if isinstance(raw,dict) else None
    if not isinstance(token,str) or not TOKEN_SHAPE.fullmatch(token):
        raise Invalid("invalid_signin")
    now=int(time.time())
    with closing(db_open(path)) as db, db:
        row=db.execute("DELETE FROM email_demo_tokens WHERE digest=? AND expires_at>? RETURNING email",
                       (token_digest(token),now)).fetchone()
        if not row:
            raise Invalid("invalid_signin")
        session=secrets.token_urlsafe(32)
        db.execute("INSERT INTO email_demo_sessions VALUES (?,?,?)",(token_digest(session),row["email"],now+3600))
    return session

def demo_account(path, user):
    if not user:
        return {"signed_in":False}
    with closing(db_open(path)) as db:
        row=db.execute("""SELECT r.id, r.pass_type, r.fee_draft, p.received_at
          FROM registrations r LEFT JOIN payment_evidence p ON p.registration_id=r.id WHERE r.email=?""",(user[0],)).fetchone()
    reg=dict(reference=row["id"], pass_type=row["pass_type"],fee_draft=row["fee_draft"],
             status="pending_review" if row["received_at"] else "awaiting_payment") if row else None
    return {"signed_in":True,"email":user[0],"registration":reg}



FORM_KEYS=("first_name","last_name","badge_name","phone","country","affiliation","job_title",
           "category","pass_type","participation","abstract_reference","workshop_level","receipt_requested",
           "meal_preference","allergen","dietary_other","access_support")

def demo_registration(path,user):
    """Return the signed-in user's saved registration so steps 1 and 2 can be reopened."""
    if not user:
        raise Invalid("signin_required")
    with closing(db_open(path)) as db:
        row=db.execute("""SELECT r.*, s.meal_preference, s.allergen, s.dietary_other, s.access_support,
           s.sensitive_consent_at, p.registration_id AS has_receipt FROM registrations r
           LEFT JOIN event_support s ON s.registration_id=r.id
           LEFT JOIN payment_evidence p ON p.registration_id=r.id WHERE r.email=?""",(user[0],)).fetchone()
    if not row:
        raise Invalid("invalid_resume")
    if row["has_receipt"]:
        raise Invalid("edit_locked")
    fields={k:row[k] for k in FORM_KEYS}
    fields["receipt_requested"]=bool(row["receipt_requested"])
    fields["sensitive_consent"]=bool(row["sensitive_consent_at"])
    return {"fields":fields}

EDITABLE=("first_name","last_name","badge_name","phone","country","affiliation","job_title")
REQUIRED_EDITS={"first_name","last_name","phone","country","affiliation"}

def demo_edit(path,user,raw):
    if not user:
        raise Invalid("signin_required")
    incoming=raw.get("fields") if isinstance(raw,dict) else None
    if incoming is not None and not isinstance(incoming,dict):
        raise Invalid("invalid_fields")
    with closing(db_open(path)) as db, db:
        if incoming is not None:
            db.execute("BEGIN IMMEDIATE")
        row=db.execute("""SELECT r.id, r.first_name,r.last_name,r.badge_name,r.phone,
           r.country,r.affiliation,r.job_title,p.registration_id AS has_receipt
           FROM registrations r LEFT JOIN payment_evidence p ON p.registration_id=r.id
           WHERE r.email=?""",(user[0],)).fetchone()
        if not row:
            raise Invalid("invalid_resume")
        if row["has_receipt"]:
            raise Invalid("edit_locked")
        if incoming is None:
            return {"fields":{k:row[k] or "" for k in EDITABLE}}
        out={}
        for k in EDITABLE:
            raw_value=incoming.get(k,"")
            if not isinstance(raw_value,str) or len(raw_value)>FIELDS[k] or any(ord(ch)<32 for ch in raw_value):
                raise Invalid("invalid_fields")
            value=raw_value.strip()
            if not value and k in REQUIRED_EDITS:
                raise Invalid("required_fields")
            out[k]=value or None
        db.execute("""UPDATE registrations SET first_name=?,last_name=?,badge_name=?,phone=?,
                 country=?,affiliation=?,job_title=? WHERE id=? AND email=?""",
                   (*(out[k] for k in EDITABLE),row["id"],user[0]))
        return {"updated":True}



PRESENTATION_LIMIT = 8 * 1024 * 1024
PRESENTATION_SCHEMA = """
CREATE TABLE IF NOT EXISTS presentation_submissions (
 reference TEXT PRIMARY KEY, created_at TEXT NOT NULL, email TEXT NOT NULL,
 track TEXT NOT NULL CHECK(track IN ('eposter','talk')),
 presenter TEXT NOT NULL, affiliation TEXT NOT NULL, title TEXT NOT NULL, abstract TEXT NOT NULL,
 coauthors TEXT NOT NULL, keywords TEXT NOT NULL,
 method TEXT NOT NULL CHECK(method IN ('file','link')),
 filename TEXT, mime_type TEXT, file_content BLOB, material_url TEXT,
 CHECK ((method='file' AND file_content IS NOT NULL AND material_url IS NULL)
     OR (method='link' AND file_content IS NULL AND material_url IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS presentation_owner ON presentation_submissions(email,created_at);
CREATE UNIQUE INDEX IF NOT EXISTS presentation_one_per_track ON presentation_submissions(email,track);
CREATE TABLE IF NOT EXISTS presentation_applicant_details (
 reference TEXT PRIMARY KEY REFERENCES presentation_submissions(reference) ON DELETE CASCADE,
 category TEXT NOT NULL CHECK(category IN ('government','private','student')),
 phone TEXT NOT NULL, country TEXT NOT NULL, job_title TEXT
);
CREATE TABLE IF NOT EXISTS presentation_support (
 reference TEXT PRIMARY KEY REFERENCES presentation_submissions(reference) ON DELETE CASCADE,
 badge_name TEXT, meal_preference TEXT, dietary_other TEXT, allergen TEXT, access_support TEXT,
 sensitive_consent_at TEXT, receipt_requested INTEGER NOT NULL CHECK(receipt_requested IN (0,1))
);
"""

def presentation_request(path,user,raw,listing=False):
    if not user: raise Invalid("signin_required")
    email=user[0]
    with closing(db_open(path)) as db, db:
        if listing:
            rows=db.execute("""SELECT reference, track, title, created_at FROM presentation_submissions
                              WHERE email=? ORDER BY created_at DESC LIMIT 50""",(email,)).fetchall()
            profile=db.execute("""SELECT p.presenter,p.affiliation,d.category,d.phone,d.country,d.job_title,s.badge_name
                FROM presentation_submissions p JOIN presentation_applicant_details d ON d.reference=p.reference
                LEFT JOIN presentation_support s ON s.reference=p.reference WHERE p.email=? ORDER BY p.created_at DESC,p.reference DESC LIMIT 1""",(email,)).fetchone()
            if not profile:
                profile=db.execute("""SELECT first_name||' '||last_name AS presenter,affiliation,category,phone,country,job_title,badge_name
                    FROM registrations WHERE email=?""",(email,)).fetchone()
            return {"submissions":[dict(row) for row in rows],"profile":dict(profile) if profile else {}}
        if not isinstance(raw,dict) or raw.get("ack") is not True:
            raise Invalid("invalid_submission")
        text={}
        for key,limit in (("presenter",120),("affiliation",180),("title",220),("abstract",2400),("coauthors",400),("keywords",200)):
            value=raw.get(key,"")
            if not isinstance(value,str) or len(value)>limit or any(ord(c)<32 and not (key=="abstract" and c in "\r\n\t") for c in value):
                raise Invalid("invalid_submission")
            text[key]=value.strip()
        if not all(text[k] for k in ("presenter","affiliation","title","abstract")):
            raise Invalid("invalid_submission")
        contact=raw.get("email")
        if not isinstance(contact,str) or contact.strip().casefold()!=email:
            raise Invalid("signin_email_mismatch")
        category=raw.get("category")
        if not isinstance(category,str) or category not in RATES["both"]:
            raise Invalid("invalid_submission")
        details={}
        for key in ("phone","country","job_title","badge_name","dietary_other","allergen","access_support"):
            value=raw.get(key,"")
            if not isinstance(value,str) or len(value)>FIELDS[key] or any(
                    ord(c)<32 and not (key in {"dietary_other","allergen","access_support"} and c in "\r\n") for c in value):
                raise Invalid("invalid_submission")
            details[key]=value.strip() or None
        if not details["phone"] or not details["country"]:
            raise Invalid("invalid_submission")
        meal=raw.get("meal_preference") or None
        if meal is not None and (not isinstance(meal,str) or meal not in ENUM["meal_preference"]):
            raise Invalid("invalid_submission")
        if meal!="other":
            details["dietary_other"]=None
        has_sensitive=bool(details["allergen"] or details["access_support"])
        if has_sensitive and raw.get("sensitive_consent") is not True:
            raise Invalid("support_consent_required")
        track,method=raw.get("track"),raw.get("method")
        if track not in ("eposter","talk") or method not in ("file","link"):
            raise Invalid("invalid_submission")
        if db.execute("SELECT 1 FROM presentation_submissions WHERE email=? AND track=?",(email,track)).fetchone():
            raise Invalid("track_already_submitted")
        filename=mime=content=link=None
        if method=="link":
            link=raw.get("material_url")
            if not isinstance(link,str) or not 1<=len(link)<=2000 or re.search(r"[\s\x00-\x1f\\]",link):
                raise Invalid("invalid_material")
            parsed=urlsplit(link)
            if parsed.scheme!="https" or not parsed.hostname or parsed.username or parsed.password:
                raise Invalid("invalid_material")
        else:
            filename=raw.get("filename");encoded=raw.get("file_data")
            if (not isinstance(filename,str) or not 1<=len(filename)<=160 or re.search(r"[/\\:\x00-\x1f]",filename)
                or not isinstance(encoded,str) or len(encoded)>4*((PRESENTATION_LIMIT+2)//3)):
                raise Invalid("invalid_material")
            try: content=base64.b64decode(encoded,validate=True)
            except (ValueError,binascii.Error): raise Invalid("invalid_material") from None
            if not 32<=len(content)<=PRESENTATION_LIMIT: raise Invalid("invalid_material")
            ext=Path(filename).suffix.lower()
            if ext==".pdf" and content.startswith(b"%PDF-") and b"%%EOF" in content[-2048:]:
                mime="application/pdf"
            elif ext==".pptx" and track=="talk" and content.startswith(b"PK\x03\x04"):
                try:
                    with zipfile.ZipFile(io.BytesIO(content)) as archive:
                        names=archive.namelist()
                        if len(names)<=2000 and {"[Content_Types].xml","ppt/presentation.xml"} <= set(names) and not any(n.lower().endswith("vbaproject.bin") for n in names):
                            mime="application/vnd.openxmlformats-officedocument.presentationml.presentation"
                except (zipfile.BadZipFile,OSError,ValueError): pass
            if mime is None: raise Invalid("invalid_material")
        reference=("EP-" if track=="eposter" else "3MT-")+secrets.token_hex(6).upper()
        stamp=datetime.now(timezone.utc).isoformat()
        db.execute("""INSERT INTO presentation_submissions
          (reference,created_at,email,track,presenter,affiliation,title,abstract,coauthors,keywords,method,filename,mime_type,file_content,material_url)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
          (reference,stamp,email,track,*(text[k] for k in ("presenter","affiliation","title","abstract","coauthors","keywords")),method,filename,mime,content,link))
        db.execute("""INSERT INTO presentation_applicant_details(reference,category,phone,country,job_title)
            VALUES (?,?,?,?,?)""",(reference,category,details["phone"],details["country"],details["job_title"]))
        db.execute("""INSERT INTO presentation_support VALUES (?,?,?,?,?,?,?,?)""",
            (reference,details["badge_name"],meal,details["dietary_other"],details["allergen"],
             details["access_support"],stamp if has_sensitive else None,int(raw.get("receipt_requested") is True)))
        return {"reference":reference,"status":"local_received"}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs):
        super().__init__(*args,directory=str(ROOT),**kwargs)

    def host_ok(self):
        port = self.server.server_port
        return self.headers.get("Host") in {f"127.0.0.1:{port}",f"localhost:{port}"}

    def end_headers(self):
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Referrer-Policy","no-referrer")
        self.send_header("Cache-Control","no-store")
        if urlsplit(self.path).path=="/admin.html" or self.path.startswith("/api/admin/"):
            self.send_header("Content-Security-Policy",
                             "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; "
                             "font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
            self.send_header("X-Frame-Options","DENY")
        super().end_headers()

    def json_response(self,status,payload,cookie=None):
        data=json.dumps(payload,ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        if cookie:self.send_header("Set-Cookie",cookie)
        self.send_header("Content-Type","application/json; charset=utf-8")
        self.send_header("Content-Length",str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def send_head(self):
        if not self.host_ok():
            self.send_error(403)
            return None
        path=unquote(urlsplit(self.path).path)
        parts=PurePosixPath(path).parts[1:]
        if not parts:
            parts=("index.html",)
        if any(p.startswith(".") or "\\" in p or ":" in p for p in parts):
            self.send_error(404)
            return None
        if len(parts)==1 and parts[0] in PUBLIC:
            pass
        elif parts[0] in {"assets","hih-center"} and Path(parts[-1]).suffix.lower() in ASSETS:
            pass
        else:
            self.send_error(404)
            return None
        file=ROOT.joinpath(*parts).resolve()
        if not file.is_relative_to(ROOT) or not file.is_file():
            self.send_error(404)
            return None
        return super().send_head()

    def do_GET(self):
        if urlsplit(self.path).path=="/api/health" and self.host_ok():
            self.json_response(200,{"service":"hih-registration-local","payment_evidence":True,"email_demo":True,"edit_registration":True,"presentation_submissions":True,"admin_console":True})
            return
        super().do_GET()


    def do_POST(self):
        route=urlsplit(self.path).path
        if route.startswith("/api/admin/"):
            self.admin_post(route.rsplit("/",1)[-1])
            return
        if route not in {"/api/registrations", "/api/registration-status", "/api/payment-evidence", "/api/email-demo/request", "/api/email-demo/verify", "/api/email-demo/session", "/api/email-demo/signout", "/api/email-demo/edit", "/api/email-demo/registration", "/api/presentations", "/api/presentations/list"}:
            self.json_response(404,{"error":"not_found"})
            return
        if (not self.host_ok() or self.headers.get("Origin") != "http://"+self.headers.get("Host","") or
                self.headers.get_content_type()!="application/json"):
            self.json_response(403,{"error":"same_origin_required"})
            return
        try:
            n=int(self.headers.get("Content-Length","0"))
        except ValueError:
            n=0
        is_upload=route=="/api/payment-evidence"
        limit=(4*((PRESENTATION_LIMIT+2)//3)+18000 if route=="/api/presentations"
               else 4*((RECEIPT_LIMIT+2)//3)+4096 if is_upload else 8192)
        if not 0<n<=limit:
            self.json_response(413,{"error":"request_too_large"})
            return
        try:
            raw=json.loads(self.rfile.read(n))

            path=self.server.reg_path
            user=demo_session(path,self.headers.get("Cookie",""))
            cookie=None
            if route=="/api/email-demo/request":
                result=demo_start(path,raw)
            elif route=="/api/email-demo/verify":
                session=demo_verify(path,raw)
                cookie=DEMO_COOKIE+"="+session+"; Path=/; HttpOnly; SameSite=Strict; Max-Age=3600"
                result={"signed_in":True}
            elif route=="/api/email-demo/session":
                result=demo_account(path,user)
            elif route=="/api/email-demo/edit":
                result=demo_edit(path,user,raw)
            elif route=="/api/email-demo/registration":
                result=demo_registration(path,user)
            elif route=="/api/email-demo/signout":
                if user:
                    with closing(db_open(path)) as db, db:
                        db.execute("DELETE FROM email_demo_sessions WHERE digest=?",(token_digest(user[1]),))
                cookie=DEMO_COOKIE+"=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"
                result={"signed_in":False}
            elif route in {"/api/presentations","/api/presentations/list"}:
                result=presentation_request(path,user,raw,listing=route.endswith("/list"))
            elif route=="/api/registrations":
                if not user:
                    raise Invalid("signin_required")
                if not isinstance(raw,dict) or not isinstance(raw.get("email"),str) or raw["email"].strip().casefold()!=user[0]:
                    raise Invalid("signin_email_mismatch")
                result=create(path,raw,user[0])
            else:
                result=payment_request(path,raw,is_upload, user[0] if user else None)
        except (ValueError, UnicodeError) as error:
            code=str(error) if isinstance(error,Invalid) else "bad_request"
            status=403 if code in {"invalid_resume","invalid_signin","signin_required","signin_email_mismatch"} else 409 if code in {"evidence_exists","edit_locked","track_already_submitted"} else 400
            self.json_response(status,{"error":code})
        except sqlite3.IntegrityError:
            self.json_response(409,{"error":"duplicate_email"})
        except sqlite3.Error:
            self.json_response(503,{"error":"storage_failed"})
        else:
            self.json_response(200 if route.startswith("/api/email-demo/") or route in {"/api/registration-status","/api/presentations/list"} or (route=="/api/registrations" and result.get("updated")) else 201,result,cookie)


    def admin_post(self,action):
        if (not self.host_ok() or self.headers.get("Origin") != "http://"+self.headers.get("Host","")
                or self.headers.get_content_type()!="application/json"):
            self.json_response(403,{"error":"Same-origin admin access required."})
            return
        try:
            size=int(self.headers.get("Content-Length","0"))
            if not 0<size<=8192:
                raise admin_console.AdminError(413,"Invalid request size.")
            raw=json.loads(self.rfile.read(size))
            with closing(db_open(self.server.reg_path)) as db:
                result,cookie=admin_console.dispatch(db,self.headers,action,raw)
        except admin_console.AdminError as error:
            self.json_response(error.status,{"error":str(error)})
            return
        except (ValueError,UnicodeError):
            self.json_response(400,{"error":"Invalid request."})
            return
        except sqlite3.Error:
            self.json_response(503,{"error":"The database is busy. Try again."})
            return
        if action in {"export","download"}:
            if action=="export":
                fields,rows=result
                fp=io.StringIO(newline="")
                writer=csv.writer(fp)
                writer.writerow(fields)
                writer.writerows([excel_safe(v) for v in row] for row in rows)
                payload=fp.getvalue().encode("utf-8-sig")
                filename="HIH-"+raw["kind"]+".csv"
                content_type="text/csv; charset=utf-8"
            else:
                filename,payload=result
                content_type="application/octet-stream"
            self.send_response(200)
            self.send_header("Content-Disposition",f'attachment; filename="{filename}"')
            self.send_header("Content-Type",content_type)
            self.send_header("Content-Length",str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        self.json_response(200,result,cookie)

    def log_request(self, code="-", size="-"):
        pass

SAFE_EXPORT=("id","created_at","first_name","last_name","badge_name","email","phone","affiliation",
             "job_title","country","locale","category","pass_type","fee_draft","participation",
             "abstract_reference","workshop_level","receipt_requested","status")
def excel_safe(v):
    if isinstance(v,str) and v.lstrip().startswith(("=","+","-","@", "＝","＋","－","＠")):
        return "'"+v
    return v

def main():
    cli=argparse.ArgumentParser()
    cli.add_argument("mode",nargs="?",default="serve",choices=("serve","count","export","admin-setup","backup"))
    cli.add_argument("--port",type=int,default=8765)
    cli.add_argument("--db",type=Path,default=DB)
    args=cli.parse_args()
    path=args.db.resolve()
    if path.is_relative_to(ROOT):
        cli.error("The database must stay outside the web folder.")
    init(path)
    if args.mode=="admin-setup":
        admin_console.configure(db_open,path)
    elif args.mode=="backup":
        # The backup API includes committed WAL data and produces a consistent copy.
        dest=path.parent/("private-backup-"+datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S-%f")+".sqlite3")
        with dest.open("xb"):
            pass
        with closing(db_open(path)) as src, closing(sqlite3.connect(dest)) as snapshot:
            src.backup(snapshot)
            snapshot.execute("DELETE FROM admin_sessions")
            snapshot.execute("DELETE FROM email_demo_sessions")
            snapshot.execute("DELETE FROM email_demo_tokens")
            snapshot.execute("DELETE FROM resume_access")
            snapshot.commit()
            # Preserve the rows required for recovery, but invalidate old direct links.
            snapshot.executemany("INSERT INTO resume_access VALUES (?,?)",
                [(row[0],token_digest(secrets.token_urlsafe(32))) for row in
                 snapshot.execute("SELECT id FROM registrations").fetchall()])
            snapshot.commit()
            if snapshot.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise SystemExit("Backup integrity check failed.")
        print(dest)
    elif args.mode=="count":
        with closing(db_open(path)) as db:
            print(db.execute("SELECT COUNT(*) FROM registrations").fetchone()[0])
    elif args.mode=="export":
        dest=path.parent/("registration-export-"+datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S-%f")+".csv")
        with closing(db_open(path)) as db, dest.open("x",encoding="utf-8-sig",newline="") as fp:
            writer=csv.writer(fp)
            writer.writerow(SAFE_EXPORT)
            for row in db.execute("SELECT "+",".join(SAFE_EXPORT)+" FROM registrations ORDER BY created_at"):
                writer.writerow([excel_safe(x) for x in row])
        print(dest)
    else:
        with ThreadingHTTPServer(("127.0.0.1",args.port),Handler) as server:
            server.reg_path=path
            print(f"HIH local registration: http://127.0.0.1:{args.port}/",flush=True)
            server.serve_forever()

if __name__=="__main__":
    main()