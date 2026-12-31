// Local exclusive execution lease, not an account-wide/distributed lock.
// SIGKILL leaves the lease behind. Never silently reclaim a stale PID.
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { dirname, join } from "node:path";

type Owner = {version:1; pid:number; host:string; token:string; createdAt:string};
export type ExecutionLock = { file:string; owner:Owner; release():void };
const held=new Set<()=>void>();
process.once("exit",()=>{for(const release of [...held])try{release();}catch{/* leave unverified lock */}});
const alive = (pid:number) => {
  try {process.kill(pid,0);return true;}
  catch (e) {if ((e as NodeJS.ErrnoException).code==="ESRCH") return false; return true;}
};
function ownerOf(file:string): Owner {
  const o=JSON.parse(readFileSync(file,"utf8")) as Owner;
  if (!o || o.version!==1 || !Number.isSafeInteger(o.pid) || o.pid<1 || typeof o.host!=="string" ||
      typeof o.token!=="string" || !o.token || typeof o.createdAt!=="string") throw Error("执行锁内容无效，请人工核查，禁止自动解除");
  return o;
}
export function gameLockPath(root:string,id:string) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error("存档编号不合法");
  return join(root,".execution-locks",id+".lock");
}
export function acquireExecutionLock(file:string):ExecutionLock {
  mkdirSync(dirname(file),{recursive:true,mode:0o700});
  let fd:number;
  try {fd=openSync(file,"wx",0o600);}
  catch {throw Error("执行锁已存在或无法写入，未允许新请求；请核实进程、存档与账单");}
  const owner:Owner={version:1,pid:process.pid,host:hostname(),token:randomUUID(),createdAt:new Date().toISOString()};
  try {writeFileSync(fd,JSON.stringify(owner));fsyncSync(fd);}
  catch(e) {closeSync(fd);try{unlinkSync(file);}catch{}throw e;}
  closeSync(fd);
  let released=false;
  const release=()=>{
    if(released)return;
    released=true;
    held.delete(release);
    try {if(ownerOf(file).token===owner.token) unlinkSync(file);}
    catch(e) {if((e as NodeJS.ErrnoException).code!=="ENOENT") throw e;}
  };
  held.add(release);
  return {file,owner,release};
}
// Explicit operator review only, after checking the previous process and
// external billing. Two reviewers cannot race to remove a replacement lease.
export function reviewStaleExecutionLock(file:string,confirmed:boolean) {
  if (!confirmed) throw Error("请先确认旧进程已停止并核对账单");
  const review=acquireExecutionLock(file+".review");
  try {
    const owner=ownerOf(file);
    if(owner.host!==hostname() || alive(owner.pid)) throw Error("执行锁仍可能由活跃进程持有，拒绝解除");
    if(ownerOf(file).token!==owner.token) throw Error("执行锁已变化，拒绝解除");
    unlinkSync(file);
    return owner;
  } finally {review.release();}
}
