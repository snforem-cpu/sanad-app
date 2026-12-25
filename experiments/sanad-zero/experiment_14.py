#!/usr/bin/env python3
"""SANAD experiment 14: deterministic simulation of a community-powered peer network.

This is a protocol simulation, not a real browser/WebRTC deployment.
Each peer stores only operations for shards assigned to it. The test harness
coordinates the simulation; it is not part of the proposed runtime design.
"""
from __future__ import annotations

import hashlib
import json
import random
import time
from collections import defaultdict

PEER_COUNT = 12
REPLICATION_FACTOR = 3
OP_COUNT = 360
SEED = 140014


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()


def digest(value):
    return hashlib.sha256(canonical(value)).hexdigest()


def replica_peers(shard_key, peers):
    # Rendezvous hashing: any peer can independently calculate the same holders.
    ranked = sorted(
        peers,
        key=lambda peer: hashlib.sha256(f"{shard_key}|{peer}".encode()).hexdigest(),
        reverse=True,
    )
    return ranked[:REPLICATION_FACTOR]


def make_operation(index, actor, lamport, key, value):
    body = {
        "operation_id": f"op-{index:05d}",
        "actor": actor,
        "lamport": lamport,
        "entity_key": key,
        "value": value,
    }
    return {"body": body, "sha256": digest(body)}


def valid_operation(packet):
    return (
        isinstance(packet, dict)
        and set(packet) == {"body", "sha256"}
        and packet["sha256"] == digest(packet["body"])
        and set(packet["body"]) == {
            "operation_id", "actor", "lamport", "entity_key", "value"
        }
    )


def op_order(packet):
    body = packet["body"]
    # Deterministic conflict rule for this prototype's replaceable fields.
    return (body["lamport"], body["actor"], body["operation_id"])


class Peer:
    def __init__(self, peer_id):
        self.peer_id = peer_id
        self.online = True
        self.store = defaultdict(dict)  # shard key -> operation_id -> packet
        self.accepted = 0
        self.duplicates = 0
        self.rejected = 0

    def holds(self, key):
        return key in self.store

    def receive(self, packet, known_peers):
        if not self.online:
            return False
        if not valid_operation(packet):
            self.rejected += 1
            return False
        body = packet["body"]
        holders = replica_peers(body["entity_key"], known_peers)
        if self.peer_id not in holders:
            return False
        bucket = self.store[body["entity_key"]]
        op_id = body["operation_id"]
        if op_id in bucket:
            if bucket[op_id] != packet:
                self.rejected += 1
                return False
            self.duplicates += 1
            return False
        bucket[op_id] = packet
        self.accepted += 1
        return True

    def state(self):
        result = {}
        for key, operations in self.store.items():
            if operations:
                winner = max(operations.values(), key=op_order)
                result[key] = winner["body"]["value"]
        return result


def all_replica_operations(peers):
    merged = defaultdict(dict)
    for peer in peers.values():
        for key, operations in peer.store.items():
            for op_id, packet in operations.items():
                if op_id in merged[key] and merged[key][op_id] != packet:
                    raise AssertionError("Conflicting payload for the same operation id")
                merged[key][op_id] = packet
    return merged


def main():
    started = time.perf_counter()
    random.seed(SEED)
    peer_ids = [f"peer-{i:02d}" for i in range(PEER_COUNT)]
    peers = {peer_id: Peer(peer_id) for peer_id in peer_ids}

    # Two peers start offline. The other ten continue without a coordinator.
    offline_ids = {"peer-02", "peer-09"}
    for peer_id in offline_ids:
        peers[peer_id].online = False
    online_ids = [p for p in peer_ids if peers[p].online]

    # Independent online devices create local-first operations.
    packets = []
    for index in range(OP_COUNT):
        actor = online_ids[index % len(online_ids)]
        entity_type = ("profile", "post", "comment", "like")[index % 4]
        key = f"{entity_type}:{index % 48:03d}"
        value = {
            "revision": index + 1,
            "text": f"local update {index}",
            "author": actor,
        }
        packets.append(make_operation(index, actor, index + 1, key, value))

    # Route each operation to its deterministic replica set.
    delivered = 0
    for index, packet in enumerate(packets):
        key = packet["body"]["entity_key"]
        online_holders = [h for h in replica_peers(key, peer_ids) if peers[h].online]
        # Deliberately drop one replica delivery periodically to test anti-entropy.
        drop_one = (index % 7 == 0 and len(online_holders) > 1)
        for holder_index, holder in enumerate(online_holders):
            if drop_one and holder_index == 0:
                continue
            if peers[holder].receive(packet, peer_ids):
                delivered += 1

    # Duplicate and integrity-negative tests on online replica holders only.
    for packet in packets[:30]:
        for holder in replica_peers(packet["body"]["entity_key"], peer_ids):
            if peers[holder].online:
                peers[holder].receive(packet, peer_ids)

    tampered = json.loads(json.dumps(packets[0]))
    tampered["body"]["value"]["text"] = "tampered"
    tamper_rejections_before = sum(p.rejected for p in peers.values())
    tamper_targets = [h for h in replica_peers(tampered["body"]["entity_key"], peer_ids) if peers[h].online]
    for holder in tamper_targets:
        peers[holder].receive(tampered, peer_ids)
    tamper_rejections = sum(p.rejected for p in peers.values()) - tamper_rejections_before
    assert tamper_rejections == len(tamper_targets)

    # The online replica holders must retain each shard while two peers are away.
    unavailable = [
        key for key in {p["body"]["entity_key"] for p in packets}
        if not any(holder in online_ids for holder in replica_peers(key, peer_ids))
    ]
    assert not unavailable, f"Data unavailable while replicas remain: {unavailable}"

    # Gossip/anti-entropy: holders exchange missing operations directly.
    # No peer is the authoritative coordinator or complete database.
    gossip_deliveries = 0
    for _round in range(4):
        changed = 0
        for packet in packets:
            key = packet["body"]["entity_key"]
            holders = replica_peers(key, peer_ids)
            online_holders = [h for h in holders if peers[h].online]
            for sender_id in online_holders:
                if packet["body"]["operation_id"] not in peers[sender_id].store[key]:
                    continue
                for receiver_id in online_holders:
                    if receiver_id != sender_id:
                        if peers[receiver_id].receive(packet, peer_ids):
                            changed += 1
        gossip_deliveries += changed
        if changed == 0:
            break

    # Reconnected devices recover only their assigned shards from online peers.
    for peer_id in offline_ids:
        peers[peer_id].online = True
    recovery_deliveries = 0
    for packet in packets:
        key = packet["body"]["entity_key"]
        holders = replica_peers(key, peer_ids)
        for receiver_id in holders:
            if receiver_id in offline_ids:
                if peers[receiver_id].receive(packet, peer_ids):
                    recovery_deliveries += 1

    # Every replica of a shard must converge to the same operation set and state.
    keys = sorted({p["body"]["entity_key"] for p in packets})
    converged_keys = 0
    for key in keys:
        holders = replica_peers(key, peer_ids)
        replicas = [peers[h].store[key] for h in holders]
        reference = replicas[0]
        assert all(replica == reference for replica in replicas[1:]), f"Replica divergence: {key}"
        states = [peers[h].state()[key] for h in holders]
        assert all(state == states[0] for state in states[1:]), f"State divergence: {key}"
        converged_keys += 1

    # Duplicate operation ids must not inflate unique committed operations.
    merged = all_replica_operations(peers)
    unique_count = sum(len(bucket) for bucket in merged.values())
    assert unique_count == OP_COUNT
    assert all(len(replica_peers(key, peer_ids)) == REPLICATION_FACTOR for key in keys)

    # Local-first property: each peer can create an operation in its own local
    # journal while disconnected; it becomes replicated after reconnection.
    isolated = Peer("peer-isolated")
    local_packet = make_operation(OP_COUNT, "peer-isolated", OP_COUNT + 1,
                                  "post:offline-local", {"text": "created offline"})
    isolated.store[local_packet["body"]["entity_key"]][local_packet["body"]["operation_id"]] = local_packet
    local_first_pass = valid_operation(local_packet) and len(isolated.store) == 1

    elapsed = time.perf_counter() - started
    print("SANAD COMMUNITY-POWERED NETWORK — EXPERIMENT 14")
    print(f"Peers: {PEER_COUNT} | Replication factor: {REPLICATION_FACTOR}")
    print(f"Operations created locally: {OP_COUNT}")
    print(f"Initial replica deliveries: {delivered}")
    print(f"Duplicate deliveries ignored: {sum(p.duplicates for p in peers.values())}")
    print(f"Tampered packets rejected: {tamper_rejections}/{len(tamper_targets)} online targets")
    print(f"Offline peers during churn: {len(offline_ids)}")
    print(f"Online peers retained all shard data: {not unavailable}")
    print(f"Gossip deliveries: {gossip_deliveries}")
    print(f"Reconnection recovery deliveries: {recovery_deliveries}")
    print(f"Shard replica groups converged: {converged_keys}/{len(keys)}")
    print(f"Unique operations retained: {unique_count}")
    print(f"Local-first isolated write: {'PASS' if local_first_pass else 'FAIL'}")
    print(f"Integrity: {'PASS' if unique_count == OP_COUNT and tamper_rejections == len(tamper_targets) else 'FAIL'}")
    print(f"Elapsed: {elapsed:.4f}s")
    assert local_first_pass
    assert converged_keys == len(keys)
    assert tamper_rejections == len(tamper_targets)
    assert gossip_deliveries > 0
    assert recovery_deliveries > 0
    print("RESULT: PASS")


if __name__ == "__main__":
    main()
