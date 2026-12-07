"use strict";
// Generic action/observation loop. The owning Workflow supplies the graph,
// durable observation port, admitted execution port and effect policy.
// No extra scheduler, provider, state database or completion authority.
async function executeWorkGraph({graph,load,save,dispatch,bindingFor,concurrency=2}){
  if(!Array.isArray(graph)||typeof load!=="function"||typeof save!=="function"||typeof dispatch!=="function"||typeof bindingFor!=="function"||!Number.isSafeInteger(concurrency)||concurrency<1)throw Error("WORK_GRAPH_PORT_INVALID");
  const byId=new Map(graph.map(t=>[t.task_id,t]));
  if(byId.size!==graph.length||graph.some(t=>t.depends_on.some(d=>!byId.has(d))))throw Error("WORK_GRAPH_INVALID");
  const records=new Map(),active=new Map();
  // All immutable result commits use the same owner. Model/tool operations
  // may overlap; record writes are serialized even when two finish together.
  let tail=Promise.resolve();
  const persist=(task,record)=>{const p=tail.then(async()=>{const saved=await save(task,record);records.set(task.task_id,saved);return saved;});tail=p.catch(()=>{});return p;};
  const depsOf=task=>task.depends_on.map(id=>records.get(id));
  const ready=task=>task.depends_on.every(id=>records.get(id)?.status==="RESULT");
  // Restore only in dependency order; bind the exact upstream observations.
  let changed=true;
  while(changed){changed=false;
    for(const task of graph){
      if(records.has(task.task_id)||!ready(task))continue;
      const saved=await load(task);
      if(!saved)continue;
      if(saved.binding!==bindingFor(task,depsOf(task))||!["DISPATCHED","RESULT","FAILED"].includes(saved.status))throw Error("WORK_GRAPH_RESTORE_BINDING_MISMATCH");
      records.set(task.task_id,saved);changed=true;
    }
  }
  let fatal=null;
  function start(task){
    const dependencies=depsOf(task),binding=bindingFor(task,dependencies);
    const job=(async()=>{
      await persist(task,{status:"DISPATCHED",binding});
      let observation;
      try{observation=await dispatch(task,dependencies,binding);}
      catch(error){
        // Execution with unknown effect is not a confirmed failure. The
        // adapter must reconcile it by the original identity before replay.
        if(error?.outcome_unknown===true)return;
        await persist(task,{status:"FAILED",binding,code:String(error?.code||"TASK_EXECUTION_FAILED").split(":")[0]});return;
      }
      await persist(task,{status:"RESULT",binding,observation});
    })().catch(error=>{fatal??=error;}).finally(()=>active.delete(task.task_id));
    active.set(task.task_id,job);
  }
  while(true){
    if(!fatal)for(const task of graph){
      if(active.size>=concurrency)break;
      if(!records.has(task.task_id)&&!active.has(task.task_id)&&ready(task))start(task);
    }
    if(!active.size)break;
    await Promise.race(active.values());
  }
  if(fatal)throw fatal;
  return graph.map(task=>({task_id:task.task_id,...(records.get(task.task_id)||{status:"DEPENDENCY_PENDING"})}));
}
module.exports={executeWorkGraph};
