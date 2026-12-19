#!/usr/bin/python3
import fcntl, os, re, shutil, subprocess, sys, time
from pathlib import Path
os.umask(0o077)
lock=open('/run/ko-demo-retention.lock','w')
fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
root=Path('/var/www/ko-demo/releases')
link=root.parent/'current'
archive=Path('/var/backups/ko-demo/sources')
archive.mkdir(mode=0o700,exist_ok=True)
current=link.resolve(strict=True)
assert root.resolve()==root and current.parent==root and (current/'.access-ready').is_file()
def valid(p):
 return p.is_dir() and not p.is_symlink() and re.fullmatch(r'v\d+(-\d+)*|(?:access|daily|department)-v\d+|ko-demo-release-\d+',p.name)
previous=sorted([p for p in root.iterdir() if valid(p) and p.stat().st_mtime<current.stat().st_mtime],key=lambda p:p.stat().st_mtime,reverse=True)
assert len(previous)>=2 and all((p/'.next/BUILD_ID').is_file() for p in previous[:2])
print('keep',current.name,*[p.name for p in previous[:2]],flush=True)
subprocess.run(['systemctl','is-active','--quiet','ko-demo-web'],check=True)
subprocess.run(['curl','-fsS','--max-time','15','https://ko-demo.62.238.101.37.sslip.io/members','-o','/dev/null'],check=True)
for p in previous[2:]:
 if time.time()-p.stat().st_mtime<86400:continue
 if not (p/'package-lock.json').is_file() or not (p/'app').is_dir():continue
 if sys.argv[1:]!=['--apply']:
  print('archive',p.name)
  continue
 final=archive/(p.name+'.tar.gz')
 tmp=archive/(p.name+'.partial')
 if final.exists(): continue
 subprocess.run(['tar','-C',str(root),'--one-file-system','--exclude='+p.name+'/node_modules','--exclude='+p.name+'/.next','-czf',str(tmp),p.name],check=True)
 subprocess.run(['tar','-C',str(root),'-dzf',str(tmp)],check=True)
 assert p.parent==root and p.resolve()==p and valid(p) and link.resolve()==current and p!=current
 assert not any(line.split()[4].startswith(str(p)+'/') or line.split()[4]==str(p) for line in open('/proc/self/mountinfo'))
 assert shutil.rmtree.avoids_symlink_attacks
 tmp.rename(final)
 shutil.rmtree(p)
 print('archived',p.name,flush=True)
