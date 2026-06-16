#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const http = require('http');

const command = process.argv[2];
const argument = process.argv[3];

// Internalized core templates to maintain zero external runtime dependencies
const TEMPLATE_SPEC = {
    "framework": "Opc Engine",
    "version": "1.0.0",
    "memory_map": { "0": "PC", "1": "MOUSE_X", "2": "MOUSE_Y", "3": "COUNT", "10": "ENTITIES" },
    "isa": { "0x00": "END", "0x01": "SET_MEM", "0x02": "ADD_MEM", "0x03": "SUB_MEM", "0x10": "MOVE_X", "0x11": "MOVE_Y", "0x12": "FOLLOW_MOUSE", "0x13": "WRAP_SCREEN", "0x20": "JUMP_IF_GREATER", "0x21": "JUMP" }
};

const TEMPLATE_HTML = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>Opc Live Environment</title><style>body{margin:0;background:#111;overflow:hidden;}canvas{display:block;width:100vw;height:100vh;}</style></head><body><script src="engine.js"></script><script src="hmr.js"></script></body></html>`;

const TEMPLATE_ENGINE = `
const M_SZ = 64 * 1024; const mem = new ArrayBuffer(M_SZ); const u8 = new Uint8Array(mem); const i32 = new Int32Array(mem);
const PTR = { PC:0, MX:1, MY:2, CNT:3, EST:10 };

window.addEventListener('mousemove',(e)=>{i32[PTR.MX]=e.clientX;i32[PTR.MY]=e.clientY;});
window.addEventListener('touchmove',(e)=>{if(e.touches.length>0){i32[PTR.MX]=e.touches[0].clientX;i32[PTR.MY]=e.touches[0].clientY;}});

i32[PTR.CNT] = 2; 
i32[10]=100; i32[11]=150; i32[12]=30; i32[13]=0xFF0000; 
i32[14]=0; i32[15]=300; i32[16]=50; i32[17]=0x00FF00;

let prg = new Uint8Array([0x12,0x00,0x10,0x01,0x04,0x13,0x01,0x00]);

function run(b,cw,ch){
    let pc=0; const max=1000; let ops=0;
    while(pc<b.length && ops<max){
        const op=b[pc]; ops++; if(op===0x00) break;
        switch(op){
            case 0x01:{ i32[b[pc+1]]=b[pc+2]; pc+=3; break; }
            case 0x02:{ i32[b[pc+1]]+=b[pc+2]; pc+=3; break; }
            case 0x03:{ i32[b[pc+1]]-=b[pc+2]; pc+=3; break; }
            case 0x10:{ const o=PTR.EST+(b[pc+1]*4); i32[o]+=b[pc+2]; pc+=3; break; }
            case 0x11:{ const o=PTR.EST+(b[pc+1]*4); i32[o+1]+=b[pc+2]; pc+=3; break; }
            case 0x12:{ const o=PTR.EST+(b[pc+1]*4); i32[o]=i32[PTR.MX]; i32[o+1]=i32[PTR.MY]; pc+=2; break; }
            case 0x13:{ const o=PTR.EST+(b[pc+1]*4); if(i32[o]>cw)i32[o]=-30; if(i32[o+1]>ch)i32[o+1]=-30; pc+=2; break; }
            case 0x20:{ if(i32[b[pc+1]]>b[pc+2]){ pc=b[pc+3]; } else { pc+=4; } break; }
            case 0x21:{ pc=b[pc+1]; break; }
            default: pc++;
        }
    }
}

const cv = document.createElement('canvas'); cv.width=window.innerWidth; cv.height=window.innerHeight; document.body.appendChild(cv); const ctx = cv.getContext('2d');
window.addEventListener('resize',()=>{cv.width=window.innerWidth;cv.height=window.innerHeight;});

function tick(){
    run(prg,cv.width,cv.height); ctx.fillStyle='#111'; ctx.fillRect(0,0,cv.width,cv.height);
    const c=i32[PTR.CNT]; 
    for(let i=0;i<c;i++){
        const o=PTR.EST+(i*4); ctx.fillStyle='#'+i32[o+3].toString(16).padStart(6,'0');
        ctx.fillRect(i32[o]-i32[o+2]/2,i32[o+1]-i32[o+2]/2,i32[o+2],i32[o+2]);
    }
    requestAnimationFrame(tick);
}
tick();

window.OpcEngine = { b64: (s) => { prg = Uint8Array.from(atob(s), c => c.charCodeAt(0)); } };
`;

const TEMPLATE_HMR = `
const es = new EventSource('/_opchmr');
es.onmessage = (e) => {
    if (e.data === 'reload') { window.location.reload(); }
    else {
        window.OpcEngine.b64(e.data);
        console.log("⚡ Opc: Binary stream hot-swapped over background HMR network.");
    }
};
`;

switch (command) {
    case 'create':
        if (!argument) { console.error('Error: Provide directory name.'); process.exit(1); }
        createProject(argument);
        break;
    case 'run':
        startDevServer();
        break;
    case 'build':
        bundleProduction();
        break;
    default:
        showHelp();
}

function showHelp() {
    console.log(`
⚡ Opc Codebase CLI v1.0.0
Commands:
  opc create <name>  - Generate optimized AI workspace
  opc run            - Run bare-metal web server with real-time stream HMR
  opc build          - Compile down to unreadable, absolute minimal single asset
    `);
}

function createProject(dir) {
    const target = path.isAbsolute(dir) ? dir : path.join(process.cwd(), dir);
    if (!fs.existsSync(target)) fs.mkdirSync(target, { recursive: true });
    
    fs.writeFileSync(path.join(target, 'index.html'), TEMPLATE_HTML);
    fs.writeFileSync(path.join(target, 'engine.js'), TEMPLATE_ENGINE);
    fs.writeFileSync(path.join(target, 'hmr.js'), TEMPLATE_HMR);
    fs.writeFileSync(path.join(target, 'opc-spec.json'), JSON.stringify(TEMPLATE_SPEC, null, 2));
    fs.writeFileSync(path.join(target, 'app.opc'), Buffer.from([0x12, 0x00, 0x10, 0x01, 0x04, 0x13, 0x01, 0x00]));
    
    console.log(`⚡ Project '${dir}' initialized successfully.`);
}

function startDevServer() {
    const clients = [];
    const appOpcPath = path.join(process.cwd(), 'app.opc');
    
    if (fs.existsSync(appOpcPath)) {
        fs.watchFile(appOpcPath, () => {
            try {
                const code = fs.readFileSync(appOpcPath);
                const base64Payload = code.toString('base64');
                console.log(`⚡ Bytecode mutation detected. Pushing Base64 HMR stream: [${base64Payload}]`);
                clients.forEach(res => res.write(`data: ${base64Payload}\n\n`));
            } catch(e) {}
        });
    }

    http.createServer((req, res) => {
        if (req.url === '/_opchmr') {
            res.writeHead(200, {
                'Content-Type': 'text/event-stream',
                'Cache-Control': 'no-cache',
                'Connection': 'keep-alive'
            });
            clients.push(res);
            return;
        }

        let filePath = path.join(process.cwd(), req.url === '/' ? 'index.html' : req.url);
        if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
            res.writeHead(200);
            res.end(fs.readFileSync(filePath));
        } else {
            res.writeHead(404);
            res.end();
        }
    }).listen(8080, () => {
        console.log('⚡ Opc Live Runtime Operating on http://localhost:8080');
    });
}

function bundleProduction() {
    console.log('🚀 Compiling production architecture matrix...');
    const distDir = path.join(process.cwd(), 'dist');
    if (!fs.existsSync(distDir)) fs.mkdirSync(distDir);

    const appCode = fs.readFileSync(path.join(process.cwd(), 'app.opc'));
    const base64Code = appCode.toString('base64');

    const crushedHTML = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{margin:0;background:#111;overflow:hidden;}canvas{display:block;}</style></head><body><script>const M_SZ=64*1024,mem=new ArrayBuffer(M_SZ),u8=new Uint8Array(mem),i32=new Int32Array(mem),PTR={PC:0,MX:1,MY:2,CNT:3,EST:10};window.addEventListener('mousemove',e=>{i32[PTR.MX]=e.clientX;i32[PTR.MY]=e.clientY});window.addEventListener('touchmove',e=>{if(e.touches.length>0){i32[PTR.MX]=e.touches[0].clientX;i32[PTR.MY]=e.touches[0].clientY}});i32[PTR.CNT]=2;i32[10]=100;i32[11]=150;i32[12]=30;i32[13]=16711680;i32[14]=0;i32[15]=300;i32[16]=50;i32[17]=65280;let prg=Uint8Array.from(atob("${base64Code}"),c=>c.charCodeAt(0));function run(b,w,h){let p=0;while(p<b.length){const o=b[p];if(o===0)break;switch(o){case 1:{i32[b[p+1]]=b[p+2];p+=3;break}case 2:{i32[b[p+1]]+=b[p+2];p+=3;break}case 3:{i32[b[p+1]]-=b[p+2];p+=3;break}case 16:{i32[PTR.EST+b[p+1]*4]+=b[p+2];p+=3;break}case 17:{i32[PTR.EST+b[p+1]*4+1]+=b[p+2];p+=3;break}case 18:{i32[PTR.EST+b[p+1]*4]=i32[PTR.MX];i32[PTR.EST+b[p+1]*4+1]=i32[PTR.MY];p+=2;break}case 19:{const e=PTR.EST+b[p+1]*4;if(i32[e]>w)i32[e]=-30;if(i32[e+1]>h)i32[e+1]=-30;p+=2;break}case 32:{if(i32[b[p+1]]>b[p+2]){p=b[p+3]}else{p+=4}break}case 33:{p=b[p+1];break}default:p++}}}const cv=document.createElement('canvas');cv.width=window.innerWidth;cv.height=window.innerHeight;document.body.appendChild(cv);const ctx=cv.getContext('2d');window.addEventListener('resize',()=>{cv.width=window.innerWidth;cv.height=window.innerHeight});function tick(){run(prg,cv.width,cv.height);ctx.fillStyle='#111';ctx.fillRect(0,0,cv.width,cv.height);const c=i32[PTR.CNT];for(let i=0;i<c;i++){const o=PTR.EST+i*4;ctx.fillStyle='#'+i32[o+3].toString(16).padStart(6,'0');ctx.fillRect(i32[o]-i32[o+2]/2,i32[o+1]-i32[o+2]/2,i32[o+2],i32[o+2])}requestAnimationFrame(tick)}tick();</script></body></html>`;

    fs.writeFileSync(path.join(distDir, 'index.html'), crushedHTML);
    console.log('📦 Production build completed -> /dist/index.html');
}
