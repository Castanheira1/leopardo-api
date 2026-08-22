// Guarda contra a regressão do PR #367: envolver o <script> de uma tela inteira
// em um IIFE tira TODAS as funções do escopo global. Como os botões do HTML usam
// handler inline (onclick="toggleSidebar()") — e handler inline só enxerga
// função global — a tela vira um retrato: o ☰ não abre a lateral e o botão
// "Sair" fica inalcançável no celular.
//
// Este teste não precisa de banco nem de navegador: lê os HTML/JS de public/ e
// confere que todo handler inline tem uma função no escopo global.
//
// Rodar: node tests/handlers-inline.test.js

const fs = require('fs');
const path = require('path');

const PUBLIC = path.join(__dirname, '..', 'public');

// Palavras que aparecem em handler inline mas não são função da aplicação.
const IGNORAR = new Set(['if', 'return', 'typeof', 'void', 'new', 'while', 'for', 'switch', 'catch']);

/**
 * Varre o JS marcando a profundidade de cada caractere e neutralizando string,
 * template, comentário e regex — assim `function f()` dentro de um IIFE não é
 * confundido com declaração global (foi exatamente esse o furo do PR #367:
 * as funções estavam na coluna 0, mas embrulhadas num (async function(){...})()).
 */
function mapearProfundidade(js) {
    const texto = js.split('');
    const prof = new Int32Array(js.length);
    let d = 0;
    // pilha de templates: cada nível guarda a profundidade em que o `${` abriu
    const templates = [];
    let i = 0;
    const anteriorSignificativo = (pos) => {
        for (let k = pos - 1; k >= 0; k--) {
            const c = js[k];
            if (c === ' ' || c === '\t' || c === '\n' || c === '\r') continue;
            return c;
        }
        return '';
    };
    while (i < js.length) {
        const c = js[i];
        const prox = js[i + 1];
        prof[i] = d;

        if (c === '/' && prox === '/') {                       // comentário de linha
            while (i < js.length && js[i] !== '\n') { texto[i] = ' '; prof[i] = d; i++; }
            continue;
        }
        if (c === '/' && prox === '*') {                       // comentário de bloco
            texto[i] = ' '; texto[i + 1] = ' '; i += 2;
            while (i < js.length && !(js[i] === '*' && js[i + 1] === '/')) { texto[i] = ' '; prof[i] = d; i++; }
            if (i < js.length) { texto[i] = ' '; texto[i + 1] = ' '; i += 2; }
            continue;
        }
        if (c === '"' || c === "'") {                          // string
            texto[i] = ' '; i++;
            while (i < js.length && js[i] !== c) {
                if (js[i] === '\\') { texto[i] = ' '; prof[i] = d; i++; }
                if (i < js.length) { texto[i] = ' '; prof[i] = d; i++; }
            }
            if (i < js.length) { texto[i] = ' '; i++; }
            continue;
        }
        if (c === '`') {                                       // template literal
            texto[i] = ' '; i++;
            while (i < js.length) {
                if (js[i] === '\\') { texto[i] = ' '; prof[i] = d; i += 2; continue; }
                if (js[i] === '`') { texto[i] = ' '; i++; break; }
                if (js[i] === '$' && js[i + 1] === '{') {      // interpolação: volta a ser código
                    texto[i] = ' '; texto[i + 1] = ' '; prof[i] = d; prof[i + 1] = d;
                    templates.push(d); d++; i += 2;
                    break;
                }
                texto[i] = ' '; prof[i] = d; i++;
            }
            continue;
        }
        if (c === '}' && templates.length && d - 1 === templates[templates.length - 1]) {
            // fecha a interpolação e volta para dentro do template
            templates.pop(); d--; texto[i] = ' '; prof[i] = d;
            i++;
            while (i < js.length) {
                if (js[i] === '\\') { texto[i] = ' '; prof[i] = d; i += 2; continue; }
                if (js[i] === '`') { texto[i] = ' '; prof[i] = d; i++; break; }
                if (js[i] === '$' && js[i + 1] === '{') {
                    texto[i] = ' '; texto[i + 1] = ' '; prof[i] = d; prof[i + 1] = d;
                    templates.push(d); d++; i += 2; break;
                }
                texto[i] = ' '; prof[i] = d; i++;
            }
            continue;
        }
        if (c === '/') {                                       // regex literal (heurística)
            const ant = anteriorSignificativo(i);
            if (ant === '' || '(,=:[!&|?{};+-*%~^'.includes(ant)) {
                texto[i] = ' '; i++;
                while (i < js.length && js[i] !== '/') {
                    if (js[i] === '\\') { texto[i] = ' '; prof[i] = d; i++; }
                    if (js[i] === '[') { while (i < js.length && js[i] !== ']') { texto[i] = ' '; prof[i] = d; i++; } }
                    if (i < js.length) { texto[i] = ' '; prof[i] = d; i++; }
                }
                if (i < js.length) { texto[i] = ' '; i++; }
                continue;
            }
        }
        if (c === '{' || c === '(' || c === '[') d++;
        else if (c === '}' || c === ')' || c === ']') d--;
        i++;
    }
    return { texto: texto.join(''), prof };
}

/** Funções/consts declaradas no ESCOPO GLOBAL (profundidade 0) de um JS. */
function globaisDe(js) {
    const { texto, prof } = mapearProfundidade(js);
    const nomes = new Set();
    // Aceita `function f()`, `const f = () => {}` e alias (`const esc = escapeHtml;`).
    const re = /(?:^|[\n;}])[ \t]*(?:(?:async[ \t]+)?function[ \t]+([A-Za-z_$][\w$]*)[ \t]*\(|(?:const|let|var)[ \t]+([A-Za-z_$][\w$]*)[ \t]*=)/g;
    let m;
    while ((m = re.exec(texto))) {
        if (prof[m.index] === 0) nomes.add(m[1] || m[2]);
    }
    return nomes;
}

/** Scripts inline de um HTML (ignora os que têm src). */
function scriptsInline(html) {
    return [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
}

/** Scripts externos referenciados pelo HTML, na ordem de carregamento. */
function scriptsExternos(html) {
    return [...html.matchAll(/<script[^>]*\bsrc=["']([^"']+)["']/g)]
        .map((m) => m[1].replace(/^\/?/, '').split('?')[0]);
}

/** Nome das funções chamadas em handlers inline (onclick, onchange, ...). */
function handlersInline(html) {
    const nomes = new Set();
    for (const m of html.matchAll(/\son\w+\s*=\s*"([^"]*)"/g)) {
        // (^|[^.\w$]) descarta método de objeto: event.preventDefault() não é global.
        for (const c of m[1].matchAll(/(^|[^.\w$])([A-Za-z_$][\w$]*)\s*\(/g)) {
            if (!IGNORAR.has(c[2])) nomes.add(c[2]);
        }
    }
    return nomes;
}

let falhas = 0;
const paginas = fs.readdirSync(PUBLIC).filter((f) => f.endsWith('.html'));

for (const pagina of paginas) {
    const html = fs.readFileSync(path.join(PUBLIC, pagina), 'utf8');

    // Escopo global da página = scripts externos + scripts inline.
    // dashboard.js é injetado dinamicamente pelo dashboard.html, mas continua
    // sendo script clássico → as declarações dele também são globais.
    let js = scriptsInline(html).join('\n;\n');
    for (const src of [...scriptsExternos(html), ...(pagina === 'dashboard.html' ? ['dashboard.js'] : [])]) {
        const arquivo = path.join(PUBLIC, src);
        if (fs.existsSync(arquivo)) js += '\n;\n' + fs.readFileSync(arquivo, 'utf8');
    }

    // Só vale o que está no escopo global: tudo que estiver dentro de um IIFE
    // que embrulha o arquivo inteiro fica invisível para o onclick do HTML.
    const globais = globaisDe(js);
    const ausentes = [...handlersInline(html)].filter((n) => !globais.has(n)).sort();

    if (ausentes.length) {
        falhas++;
        console.error(`FAIL ${pagina}: handler inline sem função global -> ${ausentes.join(', ')}`);
    } else {
        console.log(`OK ${pagina}`);
    }
}

if (falhas) {
    console.error(`\n${falhas} página(s) com handler inline quebrado.`);
    console.error('Causa comum: o <script> da tela foi embrulhado em (async function(){...})().');
    console.error('Deixe as funções no escopo global e coloque só a inicialização dentro do IIFE de boot.');
    process.exit(1);
}
console.log(`\nHandlers inline OK (${paginas.length} páginas)`);
