import hashlib, importlib.util, sys
from pathlib import Path
from pydantic_ai.models.function import FunctionModel
from pydantic_ai.messages import ToolCallPart, ModelResponse, TextPart, ToolReturnPart, RetryPromptPart
worker_path=Path(sys.argv[1]) if len(sys.argv)>1 else Path(__file__).resolve().parents[1]/"control/pydantic-coder-worker.py"
spec=importlib.util.spec_from_file_location("scout_worker",worker_path);w=importlib.util.module_from_spec(spec);spec.loader.exec_module(w)
source='exports.first = 1;\n' + 'x'*2381 + 'exports.second = 2;\n' + 'y'*2380 + 'exports.third = 3;\n'
assert len(source)>4800
sha=hashlib.sha256(source.encode()).hexdigest();observed=[];tools=[];completed=[]
def rpc(kind,**msg):
    if kind=="role_tool":
        a=msg["arguments"];assert msg["tool"]=="source.read";assert a["path"]=="source.js"
        if a.get("expected_sha256") is not None:assert a["expected_sha256"]==sha
        observed.append(a.copy());off=a["offset_chars"];n=a["max_chars"];data=source[off:off+n]
        return {"status":"OK","tool":"source.read","data":{"path":"source.js","content":data,"sha256":sha,"offset_chars":off,"next_offset_chars":off+len(data),"source_length_chars":len(source),"truncated":off+len(data)<len(source)}}
    if kind=="complete":completed.append(msg)
    return None
w.rpc=rpc
calls=0
def model(messages,info):
    global calls
    calls+=1
    tool=next(t for t in info.function_tools if t.name=="source_read"); assert "match_offset_chars" in tool.description and "sha256" in tool.description; schema=tool.parameters_json_schema
    if calls==1:return ModelResponse(parts=[ToolCallPart("source_read",{"path":"source.js","max_chars":6000,"offset_chars":0})])
    if calls==2:
        assert not observed, "oversized page reached owner: "+str(observed)
        assert schema["properties"]["max_chars"].get("maximum")==2400 and schema["properties"]["max_chars"].get("minimum")==1
        assert any(isinstance(p,ToolReturnPart) and p.tool_name=="source_read" and isinstance(p.content,list) and p.content[0].get("type")=="less_than_equal" for m in messages for p in m.parts)
        args={"path":"source.js","max_chars":2400,"offset_chars":0}
    elif calls in (3,4):
        result=[p.content for m in messages for p in m.parts if isinstance(p,ToolReturnPart) and p.tool_name=="source_read" and isinstance(p.content,dict)][-1]
        assert result["data"]["sha256"]==sha
        args={"path":"source.js","max_chars":2400,"offset_chars":result["data"]["next_offset_chars"],"expected_sha256":sha}
    else:
        returns=[p.content["data"] for m in messages for p in m.parts if isinstance(p,ToolReturnPart) and p.tool_name=="source_read" and isinstance(p.content,dict)]
        assert len(returns)==3 and ''.join(p["content"] for p in returns)==source
        assert not returns[-1]["truncated"]
        return ModelResponse(parts=[TextPart("EXACT_SOURCE_PAGINATION_PASS")])
    return ModelResponse(parts=[ToolCallPart("source_read",args)])
config={"procedures":[],"tools":["source.read"],"inference_support":None,"system":"Read exact source","recommended_skills":[],"task":"Read all three source spans without mutation","request_limit":8}
w.run_scout(FunctionModel(model),config,w.Accounting())
assert len(observed)==3 and [x["offset_chars"] for x in observed]==[0,2400,4800]
assert len(completed)==1 and completed[0]["result"]=="EXACT_SOURCE_PAGINATION_PASS"
print("SDK_PAGE_WINDOW_AND_FULL_EXACT_PAGINATION_PASS: invalid6000 dispatched=0; exact three pages; model stub; real pinned SDK")
