const { mkdirSync, readFileSync, writeFileSync } = require("node:fs");

// 桌面宿主、离线预览和 GitHub Pages 使用同一份独立网页。
const read = path => readFileSync(path, "utf8");
const bundle = read(".build/main.js").replaceAll("</script", "<\\/script");
const page = read("web/index.html").replace("/*BUNDLE*/", () => bundle);
const licenses = [read("LICENSE"), read("web/sim/LICENSE")].join("\n");
mkdirSync(".build/site", { recursive: true });
writeFileSync(".build/site/index.html", page + "\n<!--\n" + licenses + "\n-->\n");
