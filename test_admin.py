"""Local end-to-end smoke test. Uses only an isolated temporary SQLite database."""
import base64
import csv
import io
import json
import sqlite3
import subprocess
import sys
import tempfile
import threading
import unittest
from contextlib import closing
from http.client import HTTPConnection
from pathlib import Path

import admin_console
import server


class AdminFlow(unittest.TestCase):
    def test_admin_and_registration(self):
        with tempfile.TemporaryDirectory() as folder:
            dbpath=Path(folder)/"test.sqlite3"
            server.init(dbpath)
            with closing(server.db_open(dbpath)) as db, db:
                salt="43"*24
                db.execute("INSERT INTO admin_credential VALUES (1,?,?)",
                           (salt,admin_console.password_hash("Synthetic-test-only-172",salt)))

            with server.ThreadingHTTPServer(("127.0.0.1",0),server.Handler) as http:
                http.reg_path=dbpath
                thread=threading.Thread(target=http.serve_forever,daemon=True)
                thread.start()
                host=f"127.0.0.1:{http.server_port}"

                def request(path,data=None,cookie="",origin=None):
                    conn=HTTPConnection("127.0.0.1",http.server_port,timeout=10)
                    headers={"Cookie":cookie}
                    if data is not None:
                        headers.update({"Content-Type":"application/json","Origin":origin or "http://"+host})
                    try:
                        conn.request("GET" if data is None else "POST",path,
                                     None if data is None else json.dumps(data),headers)
                        response=conn.getresponse()
                        body=response.read()
                        if response.getheader("Content-Type","").startswith("application/json"):
                            body=json.loads(body)
                        return response.status,body,dict(response.getheaders())
                    finally:
                        conn.close()

                def post(path,data,cookie="",status=200):
                    code,result,headers=request(path,data,cookie)
                    self.assertEqual(code,status,result)
                    return result,headers

                try:
                    for page in ("/","/register.html","/submit.html","/admin.html"):
                        status,body,headers=request(page)
                        self.assertEqual(status,200)
                        self.assertIn(b"hih-cards.css",body)
                        if page=="/admin.html": self.assertIn("Content-Security-Policy",headers)
                    self.assertEqual(request("/hih-cards.css")[0],200)
                    self.assertEqual(request("/admin_console.py")[0],404)
                    self.assertEqual(request("/api/admin/queue",{"kind":"attendees"},origin="https://elsewhere.invalid")[0],403)

                    demo=post("/api/email-demo/request",{"email":"qa@example.invalid"})[0]
                    attendee=post("/api/email-demo/verify",{"token":demo["demo_token"]})[1]["Set-Cookie"].split(";")[0]
                    post("/api/admin/queue",{"kind":"attendees"},attendee,401)
                    post("/api/admin/login",{"password":"Wrong-example-password"},status=401)
                    adm=post("/api/admin/login",{"password":"Synthetic-test-only-172"})[1]["Set-Cookie"].split(";")[0]

                    reg_data={"first_name":"=Synthetic","last_name":"Applicant","affiliation":"Example",
                         "email":"qa@example.invalid","phone":"+65000","country":"Thailand","locale":"en",
                         "participation":"attendee","pass_type":"both","category":"student","notice_ack":True,
                         "allergen":"NEVER_EXPORTED","sensitive_consent":True}
                    reg=post("/api/registrations",reg_data,attendee,201)[0]
                    ref=reg["reference"]
                    saved=post("/api/email-demo/registration",{},attendee)[0]["fields"]
                    self.assertEqual((saved["pass_type"],saved["category"],saved["allergen"]),("both","student","NEVER_EXPORTED"))
                    self.assertTrue(saved["sensitive_consent"])
                    revised=post("/api/registrations",reg_data|{"pass_type":"workshop","category":"government","allergen":"","sensitive_consent":False},attendee)[0]
                    self.assertEqual((revised["reference"],revised["fee_draft"]),(ref,5000))
                    saved=post("/api/email-demo/registration",{},attendee)[0]["fields"]
                    self.assertEqual((saved["pass_type"],saved["allergen"],saved["sensitive_consent"]),("workshop",None,False))
                    post("/api/registrations",reg_data,attendee)
                    p={"kind":"attendees","reference":ref}
                    queue=post("/api/admin/queue",{"kind":"attendees","search":ref},adm)[0]
                    self.assertEqual(queue["counts"],{"awaiting_payment":1})
                    self.assertEqual(queue["rows"][0]["fee_draft"],4000)
                    post("/api/admin/review",p|{"state":"confirmed","version":None},adm,409)
                    pdf=b"%PDF-1.4\n%synthetic test file only\n%%EOF"
                    post("/api/payment-evidence",{"reference":ref,"transferred_at":"2026-12-18T10:00",
                         "sample_ack":True,"attachment":base64.b64encode(pdf).decode()},attendee,201)
                    self.assertEqual(post("/api/registrations",reg_data,attendee,409)[0],{"error":"edit_locked"})
                    post("/api/email-demo/registration",{},attendee,409)
                    post("/api/admin/review",p|{"state":"needs_follow_up","version":None},adm,400)
                    post("/api/admin/review",p|{"state":"confirmed","version":None,"note":"Verified sample"},adm)
                    post("/api/admin/review",p|{"state":"confirmed","version":None},adm,409)
                    snapshot=post("/api/admin/detail",p,adm)[0]
                    self.assertEqual(snapshot["history"][0]["note"],"Verified sample")
                    self.assertNotIn("NEVER_EXPORTED",json.dumps(snapshot))
                    post("/api/admin/download",p,attendee,401)
                    payload,headers=post("/api/admin/download",p,adm)
                    self.assertEqual(payload,pdf)
                    self.assertTrue(headers["Content-Disposition"].startswith("attachment;"))
                    payload,_=post("/api/admin/export",{"kind":"attendees","state":"confirmed"},adm)
                    text=payload.decode("utf-8-sig"); row=next(csv.DictReader(io.StringIO(text)))
                    self.assertEqual(row["state"],"confirmed")
                    self.assertEqual(row["name"],"'=Synthetic Applicant")
                    self.assertNotIn("NEVER_EXPORTED",text)

                    profile=post("/api/presentations/list",{},attendee)[0]["profile"]
                    self.assertEqual(profile["country"],"Thailand")
                    self.assertEqual(profile["category"],"student")
                    entry_data={"track":"talk","method":"link","ack":True,"title":"Synthetic talk",
                        "abstract":"Sample","presenter":"Synthetic Presenter","affiliation":"Example",
                        "material_url":"https://example.invalid/talk","email":"qa@example.invalid"}
                    post("/api/presentations",entry_data,attendee,400)
                    fields={"category":"government","phone":"+660000000","country":"Example country","job_title":"Analyst"}
                    post("/api/presentations",entry_data|fields|{"country":" "},attendee,400)
                    post("/api/presentations",entry_data|fields|{"email":"another@example.invalid"},attendee,403)
                    post("/api/presentations",entry_data|fields|{"allergen":"SYNTHETIC_ALLERGEN"},attendee,400)
                    prefs={"badge_name":"Sample badge","meal_preference":"halal","allergen":"SYNTHETIC_ALLERGEN",
                           "access_support":"SYNTHETIC_SUPPORT","sensitive_consent":True,"receipt_requested":True}
                    entry=post("/api/presentations",entry_data|fields|prefs,attendee,201)[0]
                    with closing(server.db_open(dbpath)) as db:
                        row=db.execute("SELECT * FROM presentation_support WHERE reference=?",(entry["reference"],)).fetchone()
                        self.assertEqual(row["meal_preference"],"halal")
                        self.assertEqual(row["allergen"],"SYNTHETIC_ALLERGEN")
                        self.assertTrue(row["sensitive_consent_at"])
                    poster=post("/api/presentations",entry_data|fields|{"track":"eposter","title":"Synthetic poster"},attendee,201)[0]
                    self.assertTrue(poster["reference"].startswith("EP-"))
                    self.assertEqual(post("/api/presentations",entry_data|fields,attendee,409)[0],{"error":"track_already_submitted"})
                    self.assertEqual(post("/api/presentations",entry_data|fields|{"track":"eposter"},attendee,409)[0],{"error":"track_already_submitted"})
                    profile=post("/api/presentations/list",{},attendee)[0]["profile"]
                    self.assertEqual(profile["job_title"],"Analyst")
                    self.assertNotIn("allergen",profile)
                    other=post("/api/email-demo/request",{"email":"another@example.invalid"})[0]
                    other_cookie=post("/api/email-demo/verify",{"token":other["demo_token"]})[1]["Set-Cookie"].split(";")[0]
                    self.assertEqual(post("/api/presentations/list",{},other_cookie)[0],{"submissions":[],"profile":{}})
                    p={"kind":"entries","reference":entry["reference"]}
                    detail=post("/api/admin/detail",p,adm)[0]["record"]
                    self.assertEqual(detail["track"],"talk")
                    self.assertEqual(detail["phone"],fields["phone"])
                    self.assertEqual(detail["category"],fields["category"])
                    self.assertEqual(detail["badge_name"],"Sample badge")
                    self.assertNotIn("allergen",detail)
                    export,_=post("/api/admin/export",{"kind":"entries"},adm)
                    self.assertNotIn(b"SYNTHETIC_ALLERGEN",export)
                    post("/api/admin/review",p|{"state":"shortlisted","version":None},adm)
                    self.assertEqual(post("/api/admin/queue",{"kind":"entries","state":"shortlisted"},adm)[0]["total"],1)
                    post("/api/admin/logout",{},adm)
                    post("/api/admin/queue",{"kind":"entries"},adm,401)
                    outcome=subprocess.run([sys.executable,"-B","server.py","backup","--db",str(dbpath)],
                        capture_output=True,text=True,check=True,timeout=15)
                    with closing(sqlite3.connect(outcome.stdout.strip())) as backup:
                        self.assertEqual(backup.execute("PRAGMA integrity_check").fetchone()[0],"ok")
                        self.assertEqual(backup.execute("SELECT COUNT(*) FROM admin_entry_review").fetchone()[0],1)
                        self.assertEqual(backup.execute("SELECT COUNT(*) FROM email_demo_sessions").fetchone()[0],0)
                finally:
                    http.shutdown()
                    thread.join(timeout=5)


if __name__ == "__main__":
    unittest.main()
