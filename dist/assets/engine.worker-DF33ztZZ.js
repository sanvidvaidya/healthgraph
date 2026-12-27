const c="/home/pyodide/hg",u=["pydantic","starlette","anyio","sniffio","idna","pyodide-http"],m="networkx-3.6.1-py3-none-any.whl";let t=null,p=null,d=[],i="healthgraph.browser";const o=e=>self.postMessage(e);async function b(){const e=performance.now(),n=new URL("/",self.location.href).href;o({type:"progress",stage:"Downloading Python runtime"}),t=await(await import(`${n}pyodide/pyodide.mjs`)).loadPyodide({indexURL:`${n}pyodide/`}),o({type:"progress",stage:"Loading pydantic, starlette, networkx"}),await t.loadPackage(u,{messageCallback:()=>{},errorCallback:()=>{}});const r=await fetch(`${n}pyodide/${m}`);if(!r.ok)throw new Error("networkx wheel missing from this deployment");t.unpackArchive(new Uint8Array(await r.arrayBuffer()),"wheel"),o({type:"progress",stage:"Loading HealthGraph engine"});const[a,h]=await Promise.all([fetch(`${n}engine/engine.zip`),fetch(`${n}engine/manifest.json`)]);if(!a.ok||!h.ok)throw new Error("Engine bundle not found on this deployment");t.unpackArchive(new Uint8Array(await a.arrayBuffer()),"zip",{extractDir:c});const y=await h.json();o({type:"progress",stage:"Importing healthgraph and loading the synthetic cohort"}),t.runPython(`
import sys
sys.path.insert(0, "${c}")
# urllib has no sockets in a browser. pyodide-http routes it through the
# browser's own XMLHttpRequest, so SMART discovery can reach real public
# FHIR servers that allow cross-origin requests.
import pyodide_http
pyodide_http.patch_all()
import healthgraph.web_bridge as _hg_bridge
`),p=t.globals.get("_hg_bridge");const g=t.runPython("import sys; sys.version.split()[0]"),w=JSON.parse(t.runPython(`
import json, pydantic, starlette, networkx
json.dumps({"pydantic": pydantic.VERSION, "starlette": starlette.__version__, "networkx": networkx.__version__})
`));o({type:"ready",info:{pyodideVersion:t.version,pythonVersion:g,libraries:w,bootMs:Math.round(performance.now()-e),manifest:y}});const f=d;d=[],f.forEach(l)}async function l(e){if(e.kind==="host"){i=e.host||i;return}if(!p){d.push(e);return}const n=performance.now();try{const s={host:i,accept:"application/json",...e.headers||{}},r=await p.handle_request(e.method,e.path,e.body??"",JSON.stringify(s)),a=JSON.parse(r);o({type:"response",id:e.id,ok:!0,status:a.status,headers:a.headers,body:a.body,ms:Math.round(performance.now()-n)})}catch(s){o({type:"response",id:e.id,ok:!1,error:String((s==null?void 0:s.message)??s)})}}self.onmessage=e=>l(e.data);b().catch(e=>o({type:"boot-error",error:String((e==null?void 0:e.message)??e)}));
