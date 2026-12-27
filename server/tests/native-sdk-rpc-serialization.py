"""Existing uncorrelated worker IPC: deterministic concurrent exchange proof."""
import importlib.util
import json
import os
from pathlib import Path
from queue import Queue
import threading
import unittest
from unittest.mock import patch

worker_path=Path(os.getenv("AC_RPC_WORKER_PATH",str(Path(__file__).resolve().parents[1]/"control/pydantic-coder-worker.py")))
spec=importlib.util.spec_from_file_location("native_worker_rpc_probe",worker_path)
worker=importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)

class OrderedChannel:
    def __init__(self):
        self.responses=Queue()
        self.first_sent=threading.Event()
        self.second_read=threading.Event()
    def send(self,line,**_):
        request=json.loads(line)
        value=request["arguments"]["offset_chars"]
        self.responses.put(json.dumps({"ok":True,"value":value}))
        if value==0:
            self.first_sent.set()
            # Force unlocked RPC to let the second thread consume first's
            # reply before first reads. With the lock, second cannot write
            # yet; the finite fixture wait expires, not the owner operation.
            self.second_read.wait(0.5)
    def readline(self):
        response=self.responses.get(timeout=2)
        if threading.current_thread().name=="second":
            self.second_read.set()
        return response

class NativeRpcSerialization(unittest.TestCase):
    def test_concurrent_rpc_response_matches_own_tool_call(self):
        channel=OrderedChannel();returned={};errors=[]
        def call(name,offset):
            try:
                returned[name]=worker.rpc("role_tool",tool="source.read",arguments={"path":"target.js","offset_chars":offset})
            except Exception as error:errors.append(type(error).__name__)
        with patch.object(worker,"print",channel.send,create=True),patch.object(worker.sys,"stdin",channel):
            first=threading.Thread(target=call,args=("first",0),name="first")
            second=threading.Thread(target=call,args=("second",1200),name="second")
            first.start();self.assertTrue(channel.first_sent.wait(2));second.start()
            first.join(3);second.join(3)
        self.assertFalse(first.is_alive() or second.is_alive())
        print("NATIVE_RPC_REPLY_CORRELATION",json.dumps(returned,sort_keys=True))
        self.assertEqual(errors,[])
        self.assertEqual(returned,{"first":0,"second":1200})

if __name__=="__main__":unittest.main()
