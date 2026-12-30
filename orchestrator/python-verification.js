"use strict";
// Existing sandbox action adapter for dependency-free Python unittest projects.
// This detects a bounded, explicit oracle convention, not all Python test runners.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const MAX_TEST_FILES=128;
const TEST_ACTION="python.unittest";
const PACKAGE_SCOPE="BOUNDED_ONE_LEVEL_EMPTY_INIT_PACKAGES";
const PACKAGE_DIRS=new Set(["api","db","ui","bot"]);
const PACKAGE_TEST_PATH=/^tests\/(?:(?:api|db|ui|bot)\/)?test_[A-Za-z0-9_]+\.py$/;
const TEST_LABEL="python3 -I -B -S (stdlib unittest discover each admitted tests/test_*.py; nonempty suites)";
// Explicit admitted source filenames come from discovery, not caller/model
// arguments. Run each named file's suite in the same isolated interpreter,
// verifying nonempty and complete execution separately; an unrelated passing
// module cannot cover a zero-test file or a suppressing load_tests hook.
// Flat discovery keeps its existing module loading behavior, but a passing
// imported TestCase (or selective load_tests hook) is not evidence that the
// explicitly selected original file actually exercised its own suite.
const FLAT_DISCOVERY=`suite=unittest.TestLoader().discover('tests',pattern=os.path.basename(rel))
    name=os.path.basename(rel)[:-3]
    module=sys.modules.get(name)
    expected=os.path.join(os.getcwd(),rel)
    def own_cases(s):
        for item in s:
            if isinstance(item,unittest.TestSuite):
                if not own_cases(item): return False
            elif not isinstance(item,unittest.TestCase) or item.__class__.__module__!=name:
                return False
        return True
    if getattr(module,'__file__',None)!=expected or getattr(getattr(module,'__spec__',None),'origin',None)!=expected or hasattr(module,'load_tests') or not own_cases(suite):
        suite=unittest.TestSuite()`;
const TEST_SCRIPT=`import os,sys,unittest,hashlib,json
sys.path.insert(0,os.getcwd())
files=sys.argv[1:]
totals=[0]*7
successful=0
rows=[]
for rel in files:
    ${FLAT_DISCOVERY}
    count=suite.countTestCases()
    result=unittest.TextTestRunner(verbosity=2).run(suite)
    values=[count,result.testsRun,len(result.skipped),len(result.expectedFailures),len(result.failures),len(result.errors),len(result.unexpectedSuccesses)]
    totals=[a+b for a,b in zip(totals,values)]
    rows.append(values)
    successful+=int(count==result.testsRun and result.testsRun>0 and not result.skipped and not result.expectedFailures and result.wasSuccessful())
digest=hashlib.sha256(json.dumps(files,separators=(',',':')).encode()).hexdigest()
if 'admitted_config_hash' in globals():
    print('DEBUGAI_PYTHON_STDLIB_CONFIG='+admitted_config_hash+':ADMITTED')
print('DEBUGAI_PYTHON_UNITTEST_FILES='+digest+':'+(';'.join(','.join(map(str,row)) for row in rows)))
print('DEBUGAI_PYTHON_UNITTEST_COMPLETE='+':'.join(map(str,totals)))
sys.exit(0 if files and successful==len(files) else 1)`;
// The original flat root discover behavior stays unchanged. Package mode
// uses exact dotted module identities rather than basename discovery, which
// would otherwise mix equal filenames across domains. Empty initializers
// avoid package-level load_tests/import side effects before module loading.
const PACKAGE_TEST_LABEL="python3 -I -B -S (stdlib unittest exact admitted one-level test package modules; nonempty suites)";
const PACKAGE_TEST_SCRIPT=TEST_SCRIPT.replace(
 "sys.path.insert(0,os.getcwd())",
 `import importlib
for package in sorted(set(['tests/__init__.py']+[os.path.dirname(p)+'/__init__.py' for p in sys.argv[1:]])):
    try:
        with open(os.open(package,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as stream:
            if stream.read(1):
                sys.exit(2)
    except OSError:
        sys.exit(2)
sys.path.insert(0,os.getcwd())`
).replace(
 FLAT_DISCOVERY,
 `name=rel[:-3].replace('/','.')
    module=importlib.import_module(name)
    expected=os.path.join(os.getcwd(),rel)
    if getattr(module,'__file__',None)!=expected or getattr(getattr(module,'__spec__',None),'origin',None)!=expected:
        sys.exit(2)
    # Package mode does not silently substitute alternate imported cases or
    # module load_tests hooks for the explicitly named original test module.
    suite=unittest.TestSuite() if hasattr(module,'load_tests') else unittest.TestLoader().loadTestsFromModule(module)
    def own_cases(s):
        for item in s:
            if isinstance(item,unittest.TestSuite):
                if not own_cases(item): return False
            elif not isinstance(item,unittest.TestCase) or item.__class__.__module__!=name:
                return False
        return True
    if not own_cases(suite):
        suite=unittest.TestSuite()`
);
const SYNTAX_SCRIPT="import sys, pathlib; p=pathlib.Path(sys.argv[1]); compile(p.read_bytes(),str(p),'exec')";
const DEPENDENCY_NAMES=/^(?:pyproject\.toml|setup\.py|setup\.cfg|Pipfile(?:\.lock)?|poetry\.lock|uv\.lock|pdm\.lock|requirements[^/]*\.txt|environment\.ya?ml|tox\.ini|noxfile\.py|pytest\.ini)$/i;
const MAX_CONFIG_BYTES=65536;
const PACKAGE_CONFIG_LABEL="python3 -I -B -S (stdlib tomllib static project preflight; "+PACKAGE_TEST_LABEL.split("(")[1];
const CONFIG_LABEL="python3 -I -B -S (stdlib tomllib static project preflight; "+TEST_LABEL.split("(")[1];
// No parsing of project configuration by the Node orchestrator and no Python
// requirement in its image. Only the existing isolated Python runner uses
// stdlib tomllib before adding any repository path or importing test modules.
const CONFIG_SCRIPT=`import os,sys,hashlib,re
expected=sys.argv.pop(1)
def deny(reason):
    print('DEBUGAI_PYTHON_STDLIB_CONFIG='+expected+':REJECTED:'+reason)
    sys.exit(78)
try:
    import tomllib
except ImportError:
    deny('TOMLLIB_UNAVAILABLE')
try:
    with open(os.open('pyproject.toml',os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as stream:
        raw=stream.read(65537)
except OSError:
    deny('CONFIG_READ_UNAVAILABLE')
if len(raw)>65536 or hashlib.sha256(raw).hexdigest()!=expected:
    deny('CONFIG_HASH_MISMATCH')
try:
    data=tomllib.loads(raw.decode('utf-8'))
except (UnicodeError,tomllib.TOMLDecodeError,ValueError,RecursionError):
    deny('CONFIG_PARSE_INVALID')
if set(data)!= {'project'} or type(data['project']) is not dict:
    deny('CONFIG_SECTION_NOT_QUALIFIED')
project=data['project']
if set(project)-{'name','version','description','requires-python','dependencies'}:
    deny('CONFIG_FIELD_NOT_QUALIFIED')
if type(project.get('name')) is not str or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]*',project['name']) or type(project.get('version')) is not str or not re.fullmatch(r'[0-9]+(?:[.][0-9]+){0,3}',project['version']):
    deny('CONFIG_STATIC_METADATA_REQUIRED')
if 'description' in project and type(project['description']) is not str:
    deny('CONFIG_FIELD_NOT_QUALIFIED')
if project.get('dependencies',[])!=[]:
    deny('CONFIG_DEPENDENCIES_NOT_QUALIFIED')
if 'requires-python' in project:
    version=project['requires-python']
    m=re.fullmatch(r'>=([0-9]{1,2})[.]([0-9]{1,2})(?:[.]([0-9]{1,2}))?',version) if type(version) is str else None
    if m is None:
        deny('CONFIG_PYTHON_VERSION_NOT_QUALIFIED')
    if sys.version_info.releaselevel!="final" or sys.version_info[:3]<tuple(int(x or 0) for x in m.groups()):
        deny('CONFIG_PYTHON_VERSION_UNMET')
admitted_config_hash=expected
`;
function metadataConfiguration(root,entries){
 if(entries.length!==1||entries[0].name!=="pyproject.toml"||!entries[0].isFile()||entries[0].isSymbolicLink())return null;
 let fd;
 try{
  fd=fs.openSync(path.join(root,"pyproject.toml"),fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  const before=fs.fstatSync(fd);if(!before.isFile()||before.size<1||before.size>MAX_CONFIG_BYTES)return null;
  const buffer=Buffer.alloc(before.size+1);let bytes=0;
  while(bytes<buffer.length){const n=fs.readSync(fd,buffer,bytes,buffer.length-bytes,null);if(!n)break;bytes+=n;}
  const after=fs.fstatSync(fd);if(bytes!==before.size||after.size!==before.size||after.mtimeMs!==before.mtimeMs)return null;
  return {path:"pyproject.toml",sha256:crypto.createHash("sha256").update(buffer.subarray(0,bytes)).digest("hex"),qualification:"ISOLATED_TOMLLIB_PREFLIGHT_REQUIRED"};
 }catch{return null;}finally{if(fd!==undefined)fs.closeSync(fd);}
}
function emptyInitializer(root,rel){
 let fd;try{const file=path.join(root,rel);if(fs.realpathSync(file)!==file)return false;fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);const st=fs.fstatSync(fd);return st.isFile()&&st.size===0;}catch{return false;}finally{if(fd!==undefined)fs.closeSync(fd);}
}
function boundedPackageEntries(dir){
 let handle;try{handle=fs.opendirSync(dir);const entries=[];let e;while((e=handle.readSync())!==null){if(entries.length>=4096)return null;entries.push(e);}return entries;}catch{return null;}finally{handle?.closeSync();}
}
function packagePathScope(root,entries){
 const dirs=entries.filter(e=>e.isDirectory()),recognized=dirs.filter(e=>PACKAGE_DIRS.has(e.name));
 const init=["tests/__init__.py"],paths=[];let detected=false,dependencyDeclared=entries.some(e=>DEPENDENCY_NAMES.test(e.name)),qualified=recognized.length===dirs.length&&dirs.length>0;
 for(const dir of recognized){
  const relative="tests/"+dir.name,children=boundedPackageEntries(path.join(root,relative));init.push(relative+"/__init__.py");
  if(!children){qualified=false;continue;}
  detected=detected||children.some(e=>/\.py$/i.test(e.name));
  dependencyDeclared=dependencyDeclared||children.some(e=>DEPENDENCY_NAMES.test(e.name));
  const tests=children.filter(e=>/^test_[A-Za-z0-9_]+\.py$/.test(e.name)&&e.isFile()&&!e.isSymbolicLink()).map(e=>relative+"/"+e.name);
  if(!tests.length||children.some(e=>!e.isFile()||e.isSymbolicLink()||(/^test_.*\.py$/i.test(e.name)&&!/^test_[A-Za-z0-9_]+\.py$/.test(e.name))))qualified=false;
  paths.push(...tests);
 }
 if(!init.every(p=>emptyInitializer(root,p))||entries.some(e=>e.isSymbolicLink()||(!e.isDirectory()&&!e.isFile())||(e.isFile()&&/^test_.*\.py$/i.test(e.name)&&!/^test_[A-Za-z0-9_]+\.py$/.test(e.name))))qualified=false;
 return {detected,qualified,paths,init,dependencyDeclared};
}
function pythonTestLabel(paths,configuration){const nested=Array.isArray(paths)&&paths.some(p=>typeof p==="string"&&p.split("/").length===3);return nested?(configuration?PACKAGE_CONFIG_LABEL:PACKAGE_TEST_LABEL):(configuration?CONFIG_LABEL:TEST_LABEL);}
function discoverPythonChecks(repo){
 const root=fs.realpathSync(repo),names=fs.readdirSync(root,{withFileTypes:true}),dir=names.find(e=>e.name==="tests");
 const dependencyEntries=names.filter(e=>DEPENDENCY_NAMES.test(e.name)),dependencyDeclared=dependencyEntries.length>0,configuration=dependencyDeclared?metadataConfiguration(root,dependencyEntries):null;
 let detected=dependencyDeclared||names.some(e=>/\.py$/i.test(e.name)&&(e.isFile()||e.isSymbolicLink()));
 const unavailable=(status,required_paths=[])=>({status,detected,required_paths,check:null,execution:"NOT_EXECUTED",coverage:"BOUNDED_ROOT_TESTS_CONVENTION"});
 if(!dir?.isDirectory()||dir.isSymbolicLink())return unavailable("NO_ROOT_TESTS_DIRECTORY");
 const entries=fs.readdirSync(path.join(root,"tests"),{withFileTypes:true});
 detected=detected||entries.some(e=>/\.py$/i.test(e.name));
 const nested=entries.some(e=>e.isDirectory())?packagePathScope(root,entries):null;
 detected=detected||!!nested?.detected;
 const tests=[...entries.filter(e=>/^test_[A-Za-z0-9_]+\.py$/.test(e.name)&&e.isFile()&&!e.isSymbolicLink()).map(e=>"tests/"+e.name),...(nested?.paths??[])].sort();
 if(!tests.length)return unavailable("NO_ROOT_UNITTEST_CANDIDATES");
 // No implicit pip or dependency installation, no conversion from pytest.
 // The only candidate configuration is one exact static project document.
 // Its content/version/dependency eligibility is decided by the isolated runtime.
 if(dependencyDeclared&&!configuration||nested?.dependencyDeclared)return unavailable("DEPENDENCY_QUALIFICATION_REQUIRED",tests.slice(0,MAX_TEST_FILES));
 if(nested&&!nested.qualified||entries.some(e=>e.isSymbolicLink())||tests.length>MAX_TEST_FILES)return unavailable("TEST_SCOPE_QUALIFICATION_REQUIRED",tests.slice(0,MAX_TEST_FILES));
 return {status:configuration?"STDLIB_CONFIGURATION_PREFLIGHT_REQUIRED":"AVAILABLE_STDLIB_DISCOVERY",detected:true,required_paths:tests,...(nested?{package_scope:PACKAGE_SCOPE}:{}),...(configuration?{configuration}:{}),...(configuration||nested?{snapshot_required_paths:[...tests,...(nested?.init??[]),...(configuration?[configuration.path]:[])]}:{}),check:{name:"test",configured:true,command:pythonTestLabel(tests,configuration)},execution:"NOT_EXECUTED",coverage:nested?PACKAGE_SCOPE:"BOUNDED_ROOT_TESTS_CONVENTION"};
}
function isPythonOraclePath(relative){
 const base=path.posix.basename(relative);
 return DEPENDENCY_NAMES.test(base)||/^test_.*\.py$/i.test(base)||/^conftest\.py$/i.test(base)||/^sitecustomize\.py$/i.test(base)||/^usercustomize\.py$/i.test(base);
}
// Internal candidate selector only. The public action still rejects all args.
function pythonGeneratedScope(discovery,changes,{staged=false,baseline=null}={}){
 if(!discovery.check||!Array.isArray(changes)||!changes.length)return null;
 const tests=changes.filter(op=>isPythonOraclePath(op.path)||/(^|\/)(?:tests?|__tests__)(\/|$)/i.test(op.path));
 if(!tests.length||tests.length>16||tests.some(op=>op.type!=="create"||!PACKAGE_TEST_PATH.test(op.path))||new Set(tests.map(op=>op.path)).size!==tests.length||
   changes.some(op=>!tests.includes(op)&&(op.type!=="replace"||!/\.py$/.test(op.path))))return null;
 const generated=tests.map(op=>op.path).sort(),original=discovery.required_paths.filter(p=>!generated.includes(p));
 if(!original.length||original.length+generated.length>MAX_TEST_FILES||generated.some(p=>!original.some(o=>path.posix.dirname(p)===path.posix.dirname(o))||discovery.required_paths.includes(p)!==staged))return null;
 if(staged){
  if(!baseline||!Array.isArray(baseline.entries))return null;
  const before=baseline.entries;
  if(generated.some(p=>before.some(e=>e.path===p))||JSON.stringify(before.filter(e=>e.type==="file"&&PACKAGE_TEST_PATH.test(e.path)).map(e=>e.path).sort())!==JSON.stringify(original))return null;
 }
 return {original,generated};
}
function pythonCandidateSelection(repo,changes,selection,{staged=false,baseline=null}={}){
 const discovery=discoverPythonChecks(repo),scope=pythonGeneratedScope(discovery,changes,{staged,baseline});
 if(!scope||!selection||Object.keys(selection).sort().join("|")!=="generated_paths|path"||JSON.stringify(selection.generated_paths)!==JSON.stringify(scope.generated)||selection.path!==null&&!scope.generated.includes(selection.path))throw Error("SANDBOX_PYTHON_CANDIDATE_TEST_SELECTION_INVALID");
 return {discovery,paths:selection.path===null?scope.original:[selection.path]};
}
function resolvePythonTest(repo,args,internal=null){
 if(Object.keys(args).length)throw Error("SANDBOX_PYTHON_ACTION_ARGS_INVALID");
 const discovery=internal?.discovery??discoverPythonChecks(repo);
 if(!discovery.check)throw Error("SANDBOX_PYTHON_TEST_SCOPE_NOT_QUALIFIED");
 const c=discovery.configuration,script=discovery.package_scope?PACKAGE_TEST_SCRIPT:TEST_SCRIPT;
 return {command:"python3",args:["-I","-B","-S","-c",c?CONFIG_SCRIPT+script:script,...(c?[c.sha256]:[]),...(internal?.paths??discovery.required_paths)],label:discovery.check.command,required_paths:internal?.paths??discovery.required_paths,...(c?{configuration:c}:{})};
}
function pythonTestReceipt(stdout,expectedPaths,configuration=null){
 const unavailable=reason=>({status:"NOT_VERIFIED",reason});
 if(!Array.isArray(expectedPaths)||!expectedPaths.length||expectedPaths.length>MAX_TEST_FILES||new Set(expectedPaths).size!==expectedPaths.length||expectedPaths.some(p=>typeof p!=="string"||!PACKAGE_TEST_PATH.test(p)))return unavailable("PYTHON_UNITTEST_FILE_SCOPE_INVALID");
 const configRows=String(stdout??"").split(/\r?\n/).filter(line=>line.startsWith("DEBUGAI_PYTHON_STDLIB_CONFIG="));
 let configReceipt=null;
 if(configuration!==null){
  const cm=configRows.length===1?/^DEBUGAI_PYTHON_STDLIB_CONFIG=([a-f0-9]{64}):(ADMITTED|REJECTED)(?::(TOMLLIB_UNAVAILABLE|CONFIG_READ_UNAVAILABLE|CONFIG_HASH_MISMATCH|CONFIG_PARSE_INVALID|CONFIG_SECTION_NOT_QUALIFIED|CONFIG_FIELD_NOT_QUALIFIED|CONFIG_STATIC_METADATA_REQUIRED|CONFIG_DEPENDENCIES_NOT_QUALIFIED|CONFIG_PYTHON_VERSION_NOT_QUALIFIED|CONFIG_PYTHON_VERSION_UNMET))?$/.exec(configRows[0]):null;
  if(!configuration||configuration.path!=="pyproject.toml"||configuration.qualification!=="ISOLATED_TOMLLIB_PREFLIGHT_REQUIRED"||!cm||cm[1]!==configuration.sha256||cm[2]==="ADMITTED"&&cm[3]||cm[2]==="REJECTED"&&!cm[3])return unavailable("PYTHON_CONFIGURATION_RECEIPT_INVALID");
  configReceipt={path:configuration.path,sha256:cm[1],status:cm[2],reason:cm[3]??null};
  if(cm[2]==="REJECTED"){
   if(cm[3]==="CONFIG_HASH_MISMATCH"||String(stdout??"").split(/\r?\n/).some(line=>line.startsWith("DEBUGAI_PYTHON_UNITTEST_")))return unavailable("PYTHON_CONFIGURATION_RECEIPT_INVALID");
   return {status:"NOT_CONFIGURED",reason:cm[3],configuration:configReceipt};
  }
 }else if(configRows.length)return unavailable("PYTHON_CONFIGURATION_RECEIPT_UNEXPECTED");
 const fileRows=String(stdout??"").split(/\r?\n/).filter(line=>line.startsWith("DEBUGAI_PYTHON_UNITTEST_FILES="));
 const fm=fileRows.length===1?/^DEBUGAI_PYTHON_UNITTEST_FILES=([a-f0-9]{64}):([0-9,;]+)$/.exec(fileRows[0]):null;
 if(!fm)return unavailable("PYTHON_UNITTEST_FILE_COVERAGE_MISSING_OR_AMBIGUOUS");
 const expectedHash=crypto.createHash("sha256").update(JSON.stringify(expectedPaths)).digest("hex");
 const encodedRows=fm[2].split(";");
 if(fm[1]!==expectedHash||encodedRows.length!==expectedPaths.length||encodedRows.some(row=>!/^\d+(?:,\d+){6}$/.test(row)))return unavailable("PYTHON_UNITTEST_FILE_COVERAGE_INVALID");
 const fields=["discovered","executed","skipped","expected_failures","failures","errors","unexpected_successes"];
 function validCounts(v){return v.every(Number.isSafeInteger)&&v[1]<=v[0]&&v.slice(2).reduce((a,b)=>a+b,0)<=v[1];}
 const countsByFile=encodedRows.map(row=>row.split(",").map(Number));
 if(countsByFile.some(v=>!validCounts(v)))return unavailable("PYTHON_UNITTEST_FILE_COVERAGE_INVALID");
 const fileTotals=fields.map((_,i)=>countsByFile.reduce((sum,v)=>sum+v[i],0));
 const files=countsByFile.map((v,i)=>{
  const passed=v[1]-v.slice(2).reduce((a,b)=>a+b,0);
  return {path:expectedPaths[i],...Object.fromEntries(fields.map((k,j)=>[k,v[j]])),passed,status:v[0]===v[1]&&passed===v[1]&&passed>0?"COMPLETED":"FAIL"};
 });
 const declared=files.length,nonempty=files.filter(f=>f.discovered>0).length,fully_executed=files.filter(f=>f.discovered===f.executed&&f.executed>0).length,successfully_executed=files.filter(f=>f.status==="COMPLETED").length;
 const file_coverage={declared,nonempty,fully_executed,successfully_executed,paths_sha256:expectedHash,files};
 const rows=String(stdout??"").split(/\r?\n/).filter(line=>line.startsWith("DEBUGAI_PYTHON_UNITTEST_COMPLETE="));
 if(rows.length!==1)return {status:"NOT_VERIFIED",reason:"PYTHON_UNITTEST_COMPLETION_MARKER_MISSING_OR_AMBIGUOUS"};
 const m=/^DEBUGAI_PYTHON_UNITTEST_COMPLETE=(\d+):(\d+):(\d+):(\d+):(\d+):(\d+):(\d+)$/.exec(rows[0]);
 if(!m)return {status:"NOT_VERIFIED",reason:"PYTHON_UNITTEST_COMPLETION_MARKER_INVALID"};
 const [discovered,executed,skipped,expected_failures,failures,errors,unexpected_successes]=m.slice(1).map(Number);
 if(!validCounts([discovered,executed,skipped,expected_failures,failures,errors,unexpected_successes]))
  return {status:"NOT_VERIFIED",reason:"PYTHON_UNITTEST_COUNTS_INVALID"};
 const passed=executed-skipped-expected_failures-failures-errors-unexpected_successes;
 if(![discovered,executed,skipped,expected_failures,failures,errors,unexpected_successes].every((n,i)=>n===fileTotals[i]))return unavailable("PYTHON_UNITTEST_FILE_COVERAGE_COUNT_MISMATCH");
 const complete=discovered===executed&&passed>0&&passed===executed&&failures===0&&errors===0&&unexpected_successes===0&&successfully_executed===declared;
 return {status:complete?"COMPLETED":"FAIL",discovered,executed,skipped,expected_failures,failures,errors,unexpected_successes,passed,file_coverage,...(configReceipt?{configuration:configReceipt}:{}),reason:complete?null:"PYTHON_UNITTEST_NOT_SUCCESSFULLY_EXECUTED"};
}
// The existing npm process-only lane may invoke a standard unittest suite
// outside the typed root-tests convention (for example a JS project with a
// Python integration oracle in checks/). Do not replace that execution or
// turn a passing legacy exit into a typed Python receipt. Observe only a
// recognizable, unambiguous no-tests/all-skipped standard report.
function discoverLegacyPythonUnittestCheck(repo,pkg){
 const scripts=pkg?.scripts,declared=scripts?.test;
 if(typeof declared!=="string"||declared.length>512||Object.hasOwn(scripts,"pretest")||Object.hasOwn(scripts,"posttest"))return null;
 const match=/^python3(?: -I)?(?: -B)? -m unittest discover -s ([A-Za-z0-9_][A-Za-z0-9_-]*(?:\/[A-Za-z0-9_][A-Za-z0-9_-]*)*)$/.exec(declared);
 if(!match)return null;
 try{
  const root=fs.realpathSync(repo),start=path.join(root,match[1]),manifest=path.join(root,"package.json");
  if(fs.realpathSync(start)!==start||!fs.lstatSync(start).isDirectory()||fs.realpathSync(manifest)!==manifest||!fs.lstatSync(manifest).isFile())return null;
  for(const rel of [".npmrc",".yarnrc",".pnpmfile.cjs",".pnp.cjs","unittest.py","unittest"])if(fs.existsSync(path.join(root,rel)))return null;
  return {declared_command:declared};
 }catch{return null;}
}
function legacyPythonUnittestNegative(result,scope){
 if(!scope||result?.command!=="npm run test"||result.pass!==true||result.code!==0||result.timed_out!==false||typeof result.stdout!=="string"||typeof result.stderr!=="string")return null;
 const prefix=result.stdout.split(/\r?\n/).filter(x=>x.trim());
 if(prefix.length!==2||!/^> (?:[^\r\n]+ )?test$/.test(prefix[0])||prefix[1]!=="> "+scope.declared_command)return null;
 const lines=result.stderr.split(/\r?\n/).filter(x=>x.trim()),divider="-".repeat(70);
 const separators=lines.flatMap((line,i)=>line===divider?[i]:[]);
 if(separators.length!==1)return null;
 const i=separators[0],total=/^Ran ([0-9]+) tests? in [0-9]+(?:\.[0-9]+)?s$/.exec(lines[i+1]||"");
 if(!total||lines.length!==i+3)return null;
 const tests=Number(total[1]);if(!Number.isSafeInteger(tests))return null;
 const zero=tests===0&&i===0&&lines[i+2]==="OK";
 const count=/^OK \(skipped=([0-9]+)\)$/.exec(lines[i+2]||"");
 const allSkipped=tests>0&&i===1&&/^s+$/.test(lines[0]||"")&&lines[0].length===tests&&count&&Number(count[1])===tests;
 if(!zero&&!allSkipped)return null;
 return {status:"NOT_VERIFIED",reason:zero?"LEGACY_PYTHON_UNITTEST_ZERO_TESTS":"LEGACY_PYTHON_UNITTEST_ALL_SKIPPED",authority:"NEGATIVE_ONLY_NOT_TYPED_ORACLE",declared_command:scope.declared_command,tests,skipped:allSkipped?tests:0};
}
module.exports={pythonGeneratedScope,pythonCandidateSelection,discoverLegacyPythonUnittestCheck,legacyPythonUnittestNegative,TEST_ACTION,TEST_LABEL,CONFIG_LABEL,PACKAGE_SCOPE,pythonTestLabel,SYNTAX_SCRIPT,discoverPythonChecks,isPythonOraclePath,resolvePythonTest,pythonTestReceipt};

