#!/usr/bin/env python3
"""Experiment 19: unified virtual memory, page store, and deterministic task scheduler."""
import hashlib, json

def sha(b): return hashlib.sha256(b).hexdigest()
def enc(x): return json.dumps(x,sort_keys=True,separators=(",",":")).encode()
def require(ok,msg):
    if not ok: raise AssertionError(msg)
    print("PASS:",msg)

class ResourceCore:
    def __init__(self, resident_limit):
        self.limit=resident_limit
        self.resident={}
        self.backing={}
        self.clock=0
        self.tasks=[]
    def write_page(self,key,value):
        self.clock+=1
        self.resident[key]={"value":value,"last":self.clock}
        self._enforce()
    def _enforce(self):
        while len(self.resident)>self.limit:
            victim=min(self.resident,key=lambda k:self.resident[k]["last"])
            raw=enc(self.resident.pop(victim)["value"])
            digest=sha(raw)
            self.backing[digest]=raw
            self.backing["map:"+victim]=digest.encode()
    def read_page(self,key):
        if key in self.resident:
            self.clock+=1
            self.resident[key]["last"]=self.clock
            return self.resident[key]["value"]
        digest=self.backing["map:"+key].decode()
        raw=self.backing[digest]
        if sha(raw)!=digest: raise ValueError("PAGE_HASH_MISMATCH")
        value=json.loads(raw)
        self.write_page(key,value)
        return value
    def submit(self,task_id,inputs):
        self.tasks.append((task_id,inputs))
    def run_tasks(self):
        result={}
        for task_id,inputs in sorted(self.tasks):
            result[task_id]=sum(self.read_page(k)["n"] for k in inputs)
        return result

def main():
    print("[19] Unified virtual resource core")
    core=ResourceCore(resident_limit=16)
    expected={}
    for i in range(128):
        value={"n":i*3}
        expected[f"p{i}"]=value
        core.write_page(f"p{i}",value)
    require(len(core.resident)<=16,"resident memory remains within configured page limit")
    require(len(core.backing)>=112,"evicted pages persisted in content-addressed backing store")
    for i in range(128):
        require(core.read_page(f"p{i}")==expected[f"p{i}"],f"page p{i} restored")
    require(len(core.resident)<=16,"page restoration still respects memory limit")
    for i in range(20):
        core.submit(f"job-{i:02d}",[f"p{i}",f"p{i+1}"])
    results=core.run_tasks()
    require(len(results)==20,"scheduler completed 20 deterministic tasks")
    require(results["job-00"]==3,"task result matches expected arithmetic")
    snapshot={k:core.read_page(k) for k in ("p0","p1","p2")}
    require(snapshot=={"p0":{"n":0},"p1":{"n":3},"p2":{"n":6}},"memory and task layer share one state model")
    print("RESIDENT_LIMIT=16")
    print("TOTAL_PAGES=128")
    print("TASKS=20")
    print("RESULT=PASS")
    print("LIMITATION=Backing pages use host memory in this simulation; this is not a new physical memory source.")

if __name__ == "__main__":
    main()
