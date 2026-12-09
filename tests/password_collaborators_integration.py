import sqlite3, glob, hashlib, time, urllib.request, urllib.error, json, http.cookiejar
from concurrent.futures import ThreadPoolExecutor
# Run only against the isolated temporary environment created by the harness.
import os
if not os.path.realpath(os.getcwd()).startswith('/tmp/pagescms-plugin-test-'):
 raise RuntimeError('Refusing to modify a non-test database')
base='http://localhost:3000'
files=glob.glob('.wrangler/state/v3/d1/miniflare-D1DatabaseObject/*.sqlite')
db=sqlite3.connect(next(p for p in files if not p.endswith('metadata.sqlite')))
db.execute('DELETE FROM password_collaborator_invite WHERE collaborator_id BETWEEN 81001 AND 81004')
db.execute('DELETE FROM password_collaborator_reset WHERE collaborator_id BETWEEN 81001 AND 81004')
db.execute('DELETE FROM collaborator WHERE id BETWEEN 81001 AND 81004')
db.execute("DELETE FROM user WHERE email IN ('existing@example.test', 'new-person@example.test', 'race@example.test')")
db.commit()
now=int(time.time()*1000)
tokens={x:x*64 for x in 'abcde'}
hashval=lambda t:hashlib.sha256(t.encode()).hexdigest()
for rowid,email in [(81001,'new-person@example.test'),(81002,'existing@example.test'),(81003,'expired@example.test'),(81004,'race@example.test')]:
 db.execute('INSERT INTO collaborator(id,type,installation_id,owner_id,repo_id,owner,repo,email,pending,created_at) VALUES(?,?,?,?,?,?,?,?,0,?)',(rowid,'user',123,456,789,'owner','repo',email,now))
for t,c,expires in [('a',81001,now+3600000),('b',81002,now+3600000),('c',81003,now-1),('e',81004,now+3600000)]:
 db.execute('INSERT INTO password_collaborator_invite VALUES(?,?,?,?)',(hashval(tokens[t]),c,expires,now))
db.execute('INSERT INTO user(id,name,email,email_verified,created_at,updated_at) VALUES(?,?,?,?,?,?)',('existing-user','Existing','existing@example.test',1,now,now))
db.commit()
def call(path,data,origin=base,opener=None):
 request=urllib.request.Request(base+path,data=json.dumps(data).encode(),headers={'Content-Type':'application/json','Origin':origin},method='POST')
 try:
  response=(opener.open(request) if opener else urllib.request.urlopen(request))
  return response.status,response.read().decode()
 except urllib.error.HTTPError as e:return e.code,e.read().decode()
def check(test,actual,expected):
 print(test, actual[0], 'PASS' if actual[0] == expected else 'FAIL')
 assert actual[0]==expected
check('disabled public signup',call('/api/auth/sign-up/email',{'name':'Attack','email':'attack@example.test','password':'AttackPassword123'}),400)
try:
 urllib.request.urlopen(base+'/api/plugins/password-collaborators/invitations?owner=owner&repo=repo&branch=main')
 raise AssertionError('Invitation list was available without a session')
except urllib.error.HTTPError as error:
 assert error.code == 401, error.code
 print('invitation list requires manager session 401 PASS')
check('invitation requires manager session',call('/api/plugins/password-collaborators/invite?owner=owner&repo=repo&branch=main',{'email':'attack@example.test'}),401)
check('reset issuance requires manager session',call('/api/plugins/password-collaborators/reset?owner=owner&repo=repo&branch=main',{'email':'new-person@example.test'}),401)
check('wrong origin',call('/api/auth/password-collaborators/activate',{'token':tokens['a'],'name':'Test','password':'MyExamplePassword123'},'https://evil.example'),403)
check('expired link',call('/api/auth/password-collaborators/activate',{'token':tokens['c'],'name':'Test','password':'MyExamplePassword123'}),400)
check('existing account protected',call('/api/auth/password-collaborators/activate',{'token':tokens['b'],'name':'Test','password':'MyExamplePassword123'}),400)
check('activation',call('/api/auth/password-collaborators/activate',{'token':tokens['a'],'name':'Test Person','password':'MyExamplePassword123'}),200)
check('link single use',call('/api/auth/password-collaborators/activate',{'token':tokens['a'],'name':'Test Person','password':'MyExamplePassword123'}),400)
with ThreadPoolExecutor(max_workers=2) as pool:
 race = list(pool.map(lambda _: call('/api/auth/password-collaborators/activate',{'token':tokens['e'],'name':'Race Test','password':'MyExamplePassword123'})[0], range(2)))
assert sorted(race) == [200, 400], race
print('concurrent use creates exactly one account PASS')
jar=http.cookiejar.CookieJar(); opener=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
check('password login',call('/api/auth/sign-in/email',{'email':'new-person@example.test','password':'MyExamplePassword123'},opener=opener),200)
uid,password=db.execute("SELECT u.id,a.password FROM user u JOIN account a ON a.user_id=u.id WHERE u.email='new-person@example.test'").fetchone()
assert password!='MyExamplePassword123' and len(password)>50
assert db.execute('SELECT user_id FROM collaborator WHERE id=81001').fetchone()[0]==uid
assert db.execute('SELECT count(*) FROM password_collaborator_invite WHERE token_hash=?',(hashval(tokens['a']),)).fetchone()[0]==0
print('password is hashed, membership linked, invitation consumed PASS')
db.execute('INSERT INTO password_collaborator_reset VALUES(?,?,?,?,?)',(hashval(tokens['d']),uid,81001,now+3600000,now));db.commit()
check('reset wrong origin',call('/api/auth/password-collaborators/reset',{'token':tokens['d'],'password':'NewExamplePassword456'},'https://evil.example'),403)
check('reset',call('/api/auth/password-collaborators/reset',{'token':tokens['d'],'password':'NewExamplePassword456'}),200)
check('reset single use',call('/api/auth/password-collaborators/reset',{'token':tokens['d'],'password':'NewExamplePassword456'}),400)
assert db.execute('SELECT count(*) FROM session WHERE user_id=?',(uid,)).fetchone()[0]==0
check('old password rejected',call('/api/auth/sign-in/email',{'email':'new-person@example.test','password':'MyExamplePassword123'}),401)
check('new password works',call('/api/auth/sign-in/email',{'email':'new-person@example.test','password':'NewExamplePassword456'}),200)
print('all integration checks passed')
