"""Run with the pinned product SDK. FunctionModel only; no API or physical model."""
import json,runpy,sys
from pydantic_ai.models.function import FunctionModel
from pydantic_ai.messages import ModelResponse,ToolCallPart,TextPart
from pydantic_ai.usage import UsageLimits
def run(worker,mode):
    ns=runpy.run_path(worker)
    run_scout=ns["run_scout"]
    events=[]
    def rpc(kind,**payload):
        events.append((kind,payload))
        if kind=="role_tool":
            assert payload["tool"] in ("source.search","dependency.map")
            return {"schema":"debugai.tool-result/v1","tool":payload["tool"],"status":"OK","data":[]}
        if kind=="account": return {"authorized":True}
        return None
    run_scout.__globals__["rpc"]=rpc
    frames=[]
    snapshots=[]
    all_tools=mode.endswith("_all")
    observe=mode.startswith("observe")
    def fake(messages,info):
        keys=sorted(t.name for t in info.function_tools)
        size=len(json.dumps([{"name":t.name,"description":t.description,"parameters":t.parameters_json_schema} for t in info.function_tools],ensure_ascii=False,separators=(",",":")).encode())
        frames.append((keys,size))
        snapshots.append([{"type":"function","function":{"name":t.name,"description":t.description,"parameters":t.parameters_json_schema}} for t in info.function_tools])
        if observe:
            return ModelResponse(parts=[TextPart("fixture")])
        if len(frames)==1:
            assert keys==["load_capability","source_read","source_search"],keys
            return ModelResponse(parts=[ToolCallPart(tool_name="source_search",args={"query":"alpha","limit":3,"max_files":50},tool_call_id="search-1"),ToolCallPart(tool_name="load_capability",args={"id":"scout_navigation"},tool_call_id="cap-1")])
        if len(frames)==2:
            assert "dependency_map" in keys and ("symbol_lookup" in keys)==all_tools and ("source_structure" in keys)==all_tools and "test_inventory" not in keys and "server_command_read" not in keys,keys
            return ModelResponse(parts=[ToolCallPart(tool_name="dependency_map",args={"path":"a.js"},tool_call_id="dep-1")])
        assert len(frames)==3
        return ModelResponse(parts=[TextPart("fixture semantic result")])
    config={"procedures":[],"recommended_skills":[],"system":"Fixed original task; registered evidence only.","tools":["source.read","source.search","dependency.map"]+(["symbol.lookup","source.structure","test.inventory","server.command.read"] if all_tools else []),"task":"Find alpha and trace its dependency.","request_limit":8,"inference_support":None,"scout_streaming":False}
    account=ns["Accounting"](set())
    run_scout(FunctionModel(fake),config,account)
    if not observe:
        assert set(x[1]["tool"] for x in events if x[0]=="role_tool")=={"source.search","dependency.map"}
        assert sum(x[0]=="role_tool" for x in events)==2
        assert all(x[1]["ids"]==[] for x in events if x[0]=="skill_observation")
        final=[x[1] for x in events if x[0]=="complete"];assert len(final)==1 and final[0]["model_calls"]==3 and final[0]["tool_calls"]==3
        assert account.calls==3
        print("PINNED_SDK_DEFERRED_TOOL_SCOPE_AND_SAME_BATCH_PASS")
    print("SDK_TOOL_FRAMES",json.dumps(frames))
    if len(sys.argv)>3:
        with open(sys.argv[3],"w") as f:json.dump(snapshots,f,ensure_ascii=False)
if __name__=="__main__":
    run(sys.argv[1],sys.argv[2])
