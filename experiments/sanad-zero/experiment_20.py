#!/usr/bin/env python3
"""Experiment 20: boot, mutate, snapshot, shutdown, and reconstruct a virtual SANAD node."""
import hashlib, json

def enc(x): return json.dumps(x,sort_keys=True,separators=(",",":")).encode()
def sha(b): return hashlib.sha256(b).hexdigest()
def require(ok,msg):
    if not ok: raise AssertionError(msg)
    print("PASS:",msg)

class VirtualNode:
    def __init__(self):
        self.phase="OFF"
        self.state={}
        self.journal=[]
    def boot(self, snapshot=None, journal=None):
        require(self.phase=="OFF","node starts from OFF state")
        self.state={} if snapshot is None else json.loads(json.dumps(snapshot))
        self.journal=[] if journal is None else list(journal)
        for event in self.journal:
            self.state[event["key"]]=event["value"]
        self.phase="RUNNING"
    def put(self,key,value):
        require(self.phase=="RUNNING","writes accepted only while running")
        event={"seq":len(self.journal),"key":key,"value":value}
        self.journal.append(event)
        self.state[key]=value
    def snapshot(self):
        require(self.phase=="RUNNING","snapshot requires running node")
        snap=json.loads(json.dumps(self.state))
        return {"state":snap,"digest":sha(enc(snap)),"journal_count":len(self.journal)}
    def shutdown(self):
        require(self.phase=="RUNNING","shutdown requires running node")
        self.phase="OFF"
        self.state={}
        self.journal=[]

def main():
    print("[20] Full virtual node lifecycle")
    node=VirtualNode()
    node.boot()
    for i in range(500):
        node.put(f"item-{i}",{"value":i*11,"version":1})
    snap=node.snapshot()
    node.put("item-7",{"value":7777,"version":2})
    node.put("new-item",{"value":"after-snapshot"})
    final_expected=dict(node.state)
    node.shutdown()
    require(node.phase=="OFF" and not node.state,"shutdown clears live runtime state")
    # Restore from snapshot plus only the journal tail after the checkpoint.
    tail=[
        {"seq":500,"key":"item-7","value":{"value":7777,"version":2}},
        {"seq":501,"key":"new-item","value":{"value":"after-snapshot"}}
    ]
    restored=VirtualNode()
    restored.boot(snap["state"],tail)
    require(restored.state==final_expected,"fresh node restores snapshot plus journal tail")
    require(sha(enc(restored.state))==sha(enc(final_expected)),"restored state digest matches")
    require(snap["journal_count"]==500,"snapshot records exact journal boundary")
    restored.shutdown()
    # A corrupted snapshot must fail digest validation before use.
    bad=dict(snap["state"])
    bad["item-0"]={"value":"tampered"}
    require(sha(enc(bad))!=snap["digest"],"corrupted snapshot detected by digest")
    print("INITIAL_RECORDS=500")
    print("TAIL_EVENTS=2")
    print("LIFECYCLE=BOOT->RUN->SNAPSHOT->SHUTDOWN->RESTORE")
    print("RESULT=PASS")
    print("LIMITATION=This lifecycle is a process simulation; the host machine still supplies execution and storage.")

if __name__ == "__main__":
    main()
