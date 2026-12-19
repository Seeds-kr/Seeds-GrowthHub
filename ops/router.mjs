// Seeds GrowthHub 프리뷰 라우터. 공개 사이트 전체가 이 파일을 지난다.
//
// seeds-router.service 는 ~/seeds-preview/router.mjs 를 실행하는데, 그건 이 파일로 가는
// 심볼릭 링크다(backup.sh 와 같은 방식). 2026-11-11 까지는 레포에 없는 복사본이라
// 고쳐도 기록이 남지 않았다. 고친 뒤에는 `sudo systemctl restart seeds-router` 를 해야
// 반영된다 — 노드는 시작할 때 한 번 읽는다.
//
// Replit 배포에서는 플랫폼 라우터가 이 역할을 한다(.replit의 deployment.router).
// 로컬에는 그게 없고 api-server는 static을 서빙하지 않으므로, 같은 오리진에서
// /api 는 api-server 로, 나머지는 빌드된 SPA 로 보내는 얇은 층이 필요하다.
// 프론트의 api() 헬퍼가 `${BASE_URL}api` 즉 상대경로를 쓰기 때문에 반드시 동일 오리진이어야 한다.
//
// 127.0.0.1 에만 바인딩한다. 외부 노출은 cloudflared 터널이 담당하며,
// 그래야 호스트 포트를 인터넷에 열지 않아도 된다.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const ROOT = "/home/harvester/Seeds-GrowthHub/artifacts/seeds/dist/public";
const API = { host: "127.0.0.1", port: 8087 };
const PORT = Number(process.env.ROUTER_PORT ?? 8088);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".map": "application/json; charset=utf-8",
};

// 대표 주소(2026-12-06~): seedsgrow.org — 동아리 계정의 Seeds 전용 터널(seeds-growthhub)로 들어온다.
// 옛 주소 seeds.harvester.kr(공용 터널)와 www 는 대표 주소로 넘긴다. 보기(GET/HEAD)는 301,
// 쓰기(POST 등)는 308 — 열어 둔 옛 탭의 요청이 GET 으로 바뀌어 사라지지 않게.
// localhost·127.0.0.1(같은 기계의 검증·브랜치 시험)은 건드리지 않는다.
//
// 2026-12-19: 대표 주소는 설정 하나(CANONICAL_HOST, 송도 .env)로 정한다 — 지금은 seeds.codes, 나중에
// seedsgrow.org 로 되돌릴 예정. 우리 주소(SEEDS_HOSTS) 가운데 대표가 아닌 것은 모두 대표로 넘긴다.
// 그래서 어느 주소로 들어와도 열리고, 검색·메일 링크·로그인 쿠키는 대표 주소 하나로 모인다.
const CANONICAL_HOST = (process.env.CANONICAL_HOST ?? "seedsgrow.org").toLowerCase();
const OUR_HOSTS = (process.env.SEEDS_HOSTS ?? "seeds.codes,www.seeds.codes,seedsgrow.org,www.seedsgrow.org,seeds.harvester.kr")
  .split(",")
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);
const REDIRECT_HOSTS = new Set(OUR_HOSTS.filter((h) => h !== CANONICAL_HOST));
// 빌드된 index.html·seo-pages.json 에 박힌 주소. 내보낼 때 대표 주소로 바꿔 끼운다.
const BAKED_ORIGIN = "https://seedsgrow.org";

// ── 검색(SEO) ───────────────────────────────────────────────────────────────
// 페이지별 제목·설명·본문 요약의 출처는 artifacts/seeds/src/lib/seo-pages.json 하나다.
// 화면(PublicLayout)도 같은 파일로 탭 제목을 맞춘다. 요청마다 수정 시각을 보고 다시
// 읽으므로 그 파일을 고친 뒤 라우터 재시작은 필요 없다.
const SEO_FILE = path.resolve(ROOT, "../../src/lib/seo-pages.json");
let seoCache = { mtimeMs: -1, data: null };
function seo() {
  try {
    const st = fs.statSync(SEO_FILE);
    if (st.mtimeMs !== seoCache.mtimeMs) {
      seoCache = { mtimeMs: st.mtimeMs, data: JSON.parse(fs.readFileSync(SEO_FILE, "utf8")) };
    }
  } catch (e) {
    // 파일이 깨지거나 없으면 마지막으로 읽은 것을 쓴다. 처음부터 없으면 기본 HTML 그대로.
    if (seoCache.data === null) console.error(`seo-pages.json 읽기 실패: ${e.message}`);
  }
  return seoCache.data;
}

// 로그인 뒤 화면. 검색에 나올 이유가 없고, 로그인 화면이 검색 결과에 뜨면 혼란만 준다.
const PRIVATE_PATH = /^\/(admin|student|mentor|evaluator|login|activate)(\/|$)|^\/apply\/success(\/|$)/;
const PERSON_PATH = /^\/people\/(mentor|staff|member)\/(\d+)$/;
const PEOPLE_KINDS = ["mentor", "staff", "member"];

function origin() {
  // 대표 주소가 정본이다. seo-pages.json 의 origin 은 예전 값이라 따르지 않는다(2026-12-19).
  return `https://${CANONICAL_HOST}`;
}

function robotsTxt() {
  // /api 는 막지 않는다(위 주석). /mentor 는 /mentors 도 막지만 그건 /people 의 옛 이름이라
  // canonical 이 /people 로 가 있어 괜찮다.
  return [
    "User-agent: *",
    "Allow: /",
    "Disallow: /admin",
    "Disallow: /student",
    "Disallow: /mentor",
    "Disallow: /evaluator",
    "Disallow: /login",
    "Disallow: /activate",
    "Disallow: /apply/success",
    "",
    `Sitemap: ${origin()}/sitemap.xml`,
    "",
  ].join("\n");
}

async function apiJson(p) {
  const r = await fetch(`http://${API.host}:${API.port}${p}`, { signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`${p} → ${r.status}`);
  return r.json();
}

let sitemapCache = { at: 0, xml: null };
async function sitemapXml() {
  if (sitemapCache.xml && Date.now() - sitemapCache.at < 10 * 60 * 1000) return sitemapCache.xml;
  const o = origin();
  const pages = Object.keys(seo()?.pages ?? { "/": {} });
  const people = [];
  for (const kind of PEOPLE_KINDS) {
    try {
      const { items } = await apiJson(`/api/people/${kind}`);
      for (const it of items ?? []) people.push(`/people/${kind}/${it.id}`);
    } catch {
      // 사람 목록을 못 가져와도 고정 페이지만으로 내보낸다.
    }
  }
  const urls = [...pages, ...people]
    .map((p) => `  <url><loc>${esc(o + p)}</loc></url>`)
    .join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  sitemapCache = { at: Date.now(), xml };
  return xml;
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}

// meta: { title, description, canonical?, h1?, body?: string[], noindex? }
async function pageMeta(urlPath) {
  const s = seo();
  if (!s) return null;
  if (PRIVATE_PATH.test(urlPath)) return { title: s.defaultTitle, description: s.defaultDescription, noindex: true };
  const key = s.aliases?.[urlPath] ?? urlPath;
  const page = s.pages?.[key];
  if (page) return { ...page, canonical: origin() + key };
  const m = PERSON_PATH.exec(urlPath);
  if (m) {
    try {
      const p = await apiJson(`/api/people/${m[1]}/${m[2]}`);
      const kind = s.kindLabel?.[m[1]] ?? "";
      const role = [p.roleTitle, p.affiliation].filter(Boolean).join(" · ");
      const tags = Array.isArray(p.tags) && p.tags.length ? ` 분야: ${p.tags.join(", ")}.` : "";
      return {
        title: `${p.name} — ${kind} · Seeds 시즈`,
        description: `${p.name}${role ? ` (${role})` : ""} — Seeds(시즈) 학생 개발자 IT 연합동아리 ${kind}.${tags}`.slice(0, 300),
        canonical: origin() + urlPath,
        h1: `${p.name} — Seeds 시즈 ${kind}`,
        body: [role, p.bio].filter(Boolean),
      };
    } catch {
      return { title: s.defaultTitle, description: s.defaultDescription, noindex: true };
    }
  }
  // 모르는 주소: 화면은 "없는 페이지" 를 그린다. 상태는 200 그대로 두되(화면 라우트가 여기
  // 목록보다 많다 — 404 로 내리면 빠뜨린 진짜 화면이 깨진다) 색인만 막는다.
  return { title: s.defaultTitle, description: s.defaultDescription, noindex: true };
}

const NAV = [
  ["/", "홈"], ["/about", "소개"], ["/program", "활동"], ["/people", "사람들"],
  ["/recruit", "모집"], ["/faq", "FAQ"], ["/apply", "지원하기"],
];

function applyMeta(html, meta) {
  const swap = (re, v) => { html = html.replace(re, (_, a, b) => a + esc(v) + b); };
  swap(/(<title>)[^<]*(<\/title>)/, meta.title);
  swap(/(<meta name="description" content=")[^"]*(")/, meta.description);
  swap(/(<meta property="og:title" content=")[^"]*(")/, meta.title);
  swap(/(<meta property="og:description" content=")[^"]*(")/, meta.description);
  const head = [];
  if (meta.canonical) {
    head.push(`<link rel="canonical" href="${esc(meta.canonical)}" />`);
    head.push(`<meta property="og:url" content="${esc(meta.canonical)}" />`);
  }
  if (meta.noindex) head.push(`<meta name="robots" content="noindex" />`);
  if (head.length) html = html.replace("</head>", () => `    ${head.join("\n    ")}\n  </head>`);
  if (meta.h1) {
    // 자바스크립트를 실행하지 않는 로봇용 요약. 화면이 뜨면 createRoot 가 통째로 바꾼다.
    // 그 전 잠깐 보일 수 있으므로 앱 글꼴·여백으로 얌전하게 그린다(색은 앱 CSS 를 물려받는다).
    const fallback =
      `<div style="max-width:720px;margin:12vh auto 0;padding:0 16px;line-height:1.75;opacity:.75">` +
      `<h1 style="font-size:1.4rem;font-weight:700;margin:0 0 1rem">${esc(meta.h1)}</h1>` +
      (meta.body ?? []).map((t) => `<p style="margin:0 0 .75rem">${esc(t)}</p>`).join("") +
      `<nav style="margin-top:1.5rem">` +
      NAV.map(([href, label]) => `<a href="${href}">${label}</a>`).join(" · ") +
      `</nav></div>`;
    html = html.replace('<div id="root"></div>', () => `<div id="root">${fallback}</div>`);
  }
  return html;
}

function serveHtml(urlPath, res) {
  fs.readFile(path.join(ROOT, "index.html"), "utf8", async (err, html) => {
    if (err) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
      return;
    }
    let meta = null;
    try {
      meta = await pageMeta(urlPath);
    } catch (e) {
      console.error(`seo meta 실패 ${urlPath}: ${e.message}`);
    }
    const headers = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" };
    if (meta?.noindex) headers["X-Robots-Tag"] = "noindex, nofollow";
    // og:image·구조화 데이터(JSON-LD)에 박힌 옛 주소를 대표 주소로.
    if (origin() !== BAKED_ORIGIN) html = html.split(BAKED_ORIGIN + "/").join(origin() + "/");
    res.writeHead(200, headers);
    res.end(meta ? applyMeta(html, meta) : html);
  });
}

const server = http.createServer((req, res) => {
  const host = String(req.headers.host ?? "").toLowerCase().split(":")[0];
  // 대표 주소에 http 로 들어오면 https 로. Cloudflare 가 붙여 주는 X-Forwarded-Proto 로
  // 판단한다(터널 안쪽은 늘 http 라 그것만으로는 모른다). 검색엔진이 http·https 를 서로
  // 다른 페이지로 세지 않게 한다.
  const insecure =
    host === CANONICAL_HOST && String(req.headers["x-forwarded-proto"] ?? "") === "http";
  if (REDIRECT_HOSTS.has(host) || insecure) {
    const code = req.method === "GET" || req.method === "HEAD" ? 301 : 308;
    res.writeHead(code, { location: `https://${CANONICAL_HOST}${req.url}` });
    res.end();
    return;
  }

  // 검색 노출(2026-12-07~ 공개). 그 전에는 사이트 전체를 noindex 로 막았다 — 개인 도메인
  // (seeds.harvester.kr) 미리보기에 실제 멘토 명단이 실려 있었기 때문. 대표 주소로 옮기면서
  // 동아리 결정으로 공개 페이지는 연다. 로그인 뒤 화면·API 는 계속 막는다.
  if (req.url === "/robots.txt") {
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    res.end(robotsTxt());
    return;
  }
  if (req.url === "/sitemap.xml") {
    sitemapXml().then(
      (xml) => {
        res.writeHead(200, {
          "content-type": "application/xml; charset=utf-8",
          "cache-control": "public, max-age=600",
        });
        res.end(xml);
      },
      () => {
        res.writeHead(503, { "content-type": "text/plain; charset=utf-8" });
        res.end("sitemap unavailable");
      },
    );
    return;
  }

  if (req.url.startsWith("/api")) {
    // JSON 응답이 검색 결과에 따로 뜨지 않게. 막는 건 색인뿐이고 크롤링은 막지 않는다 —
    // 구글은 화면을 그리려고 /api 를 불러야 한다(robots.txt 로 막으면 빈 화면을 색인한다).
    res.setHeader("X-Robots-Tag", "noindex");
    const upstream = http.request(
      {
        ...API,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, host: `127.0.0.1:${API.port}` },
      },
      (up) => {
        res.writeHead(up.statusCode, up.headers);
        up.pipe(res);
      },
    );
    upstream.on("error", (e) => {
      res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
      res.end(`api-server 연결 실패: ${e.message}`);
    });
    req.pipe(upstream);
    return;
  }

  const urlPath = decodeURIComponent(req.url.split("?")[0]);
  let file = path.join(ROOT, urlPath);

  // Directory traversal guard — the tunnel makes this reachable from outside.
  // Compared against ROOT + separator, not bare ROOT: a bare prefix check also
  // accepts a sibling like `<root>-evil`.
  const resolved = path.resolve(file);
  if (resolved !== ROOT && !resolved.startsWith(ROOT + path.sep)) {
    res.writeHead(403, { "content-type": "text/plain" });
    res.end("forbidden");
    return;
  }

  // SPA fallback: wouter routes are client-side, so any non-asset path has to
  // return index.html rather than 404. index.html 은 페이지마다 검색용 머리말을
  // 끼워서 보낸다(serveHtml).
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory() || urlPath === "/index.html") {
    if (urlPath.length > 1 && urlPath.endsWith("/") && (req.method === "GET" || req.method === "HEAD")) {
      // /about/ 같은 꼬리 빗금은 화면 라우트와 안 맞고, 검색엔진은 다른 주소로 센다.
      const q = req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
      res.writeHead(301, { location: urlPath.replace(/\/+$/, "") + q });
      res.end();
      return;
    }
    serveHtml(urlPath === "/index.html" ? "/" : urlPath, res);
    return;
  }

  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
      return;
    }
    const ext = path.extname(file);
    res.writeHead(200, {
      "content-type": TYPES[ext] ?? "application/octet-stream",
      // Hashed asset filenames are immutable; index.html must not be cached or
      // a redeploy keeps serving the old bundle.
      "cache-control": ext === ".html" ? "no-store" : "public, max-age=3600",
    });
    res.end(buf);
  });
});

server.listen(PORT, "127.0.0.1", () =>
  console.log(`seeds preview router → http://127.0.0.1:${PORT}`),
);
