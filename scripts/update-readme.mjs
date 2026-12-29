#!/usr/bin/env node
// Rebuilds the Inkference sections of README.md from the Inkference API.
// Needs INKFERENCE_API_KEY in the environment. Node 20 or newer.

import { readFile, writeFile } from "node:fs/promises";

const SITE = "https://inkference.com";
const KEY = process.env.INKFERENCE_API_KEY;
const README = process.env.README_PATH ?? "README.md";

// Project titles to leave out (case does not matter).
// Inkference has its own line at the top.
const HIDE = ["Inkference"];
const MAX_SKILLS = 12;
const MAX_SUMMARY = 90;

// Skills whose logo has another name on shields.io, or that need a shorter label.
const BADGES = {
  "React.js": { logo: "react" },
  "Python (Programming Language)": { label: "Python", logo: "python" },
  "Cascading Style Sheets (CSS)": { label: "CSS", logo: "css" },
  "Progressive Web Applications (PWAs)": { label: "PWA", logo: "pwa" },
  HTML: { logo: "html5" },
  Java: { logo: "openjdk" },
};
const LEVELS = ["beginner", "intermediate", "advanced", "expert"];

const STAGES = {
  idea: { label: "IDEA", color: "4C6EF5" },
  building: { label: "BUILDING", color: "E07B24" },
  shipped: { label: "SHIPPED", color: "3E8E5E" },
  paused: { label: "PAUSED", color: "8A8A85" },
};

async function call(path) {
  const res = await fetch(`${SITE}/v1/public${path}`, {
    headers: { Authorization: `Bearer ${KEY}`, Accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`GET ${path} failed with ${res.status}: ${await res.text()}`);
  }
  return res.json();
}

async function allProjects() {
  const out = [];
  let cursor = null;
  do {
    const query = `?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const body = await call(`/projects${query}`);
    out.push(...body.items);
    cursor = body.next ?? null;
  } while (cursor);
  return out;
}

const text = (s) => String(s ?? "").replace(/</g, "&lt;").replace(/\r?\n/g, " ").trim();
const short = (s) => {
  const t = text(s);
  return t.length > MAX_SUMMARY ? `${t.slice(0, MAX_SUMMARY).replace(/\s+\S*$/, "")}…` : t;
};
const stageOf = (p) => STAGES[p.stage] ?? null;
const shieldText = (s) => encodeURIComponent(s.replace(/-/g, "--").replace(/_/g, "__"));
const logoSlug = (name) =>
  name.toLowerCase().replace(/\+/g, "plus").replace(/#/g, "sharp").replace(/\./g, "dot").replace(/[^a-z0-9]/g, "");

function stageBadge(stage) {
  return `<img src="https://img.shields.io/badge/${shieldText(`● ${stage.label}`)}-${stage.color}?style=flat-square" alt="${stage.label}" height="18" />`;
}

function activeLine(p, me) {
  const role = p.owner.handle === me ? "" : " <sub>(contributor)</sub>";
  const summary = p.summary ? `: ${short(p.summary)}` : "";
  return `- ${stageBadge(stageOf(p))} **[${text(p.name)}](${SITE}/project/${p.id})**${role}${summary}`;
}

// The best skills first, then those that the most projects use.
function skillBadges(skills, projects) {
  const uses = (s) => projects.filter((p) => p.skills.includes(s.name)).length;
  return skills
    .toSorted((a, b) => LEVELS.indexOf(b.level) - LEVELS.indexOf(a.level) || uses(b) - uses(a))
    .slice(0, MAX_SKILLS)
    .map(({ name }) => {
      const { label = name, logo = logoSlug(name) } = BADGES[name] ?? {};
      return `<img src="https://img.shields.io/badge/${shieldText(label)}-161616?style=flat-square&logo=${logo}&logoColor=F3F3F1" alt="${text(label)}" />`;
    })
    .join("\n");
}

function replaceSection(readme, name, body) {
  const pattern = new RegExp(`(<!-- INKFERENCE:${name}:START -->)[\\s\\S]*?(<!-- INKFERENCE:${name}:END -->)`);
  if (!pattern.test(readme)) throw new Error(`README is missing the INKFERENCE:${name} markers`);
  return readme.replace(pattern, (_, start, end) => `${start}\n${body}\n${end}`);
}

async function main() {
  if (!KEY) throw new Error("Set INKFERENCE_API_KEY first.");

  const hidden = new Set(HIDE.map((t) => t.toLowerCase()));
  const [all, person] = await Promise.all([allProjects(), call("/profile")]);
  if (person.state !== "open") throw new Error("Your profile is not public.");
  const projects = all.filter((p) => stageOf(p) && !hidden.has(p.name.toLowerCase()));

  const order = { BUILDING: 0, IDEA: 1 };
  const active = projects
    .filter((p) => stageOf(p).label in order)
    .sort((a, b) => order[stageOf(a).label] - order[stageOf(b).label]);

  let readme = await readFile(README, "utf8");
  readme = replaceSection(readme, "BUILDING", active.map((p) => activeLine(p, person.person.handle)).join("\n") || "_Nothing right now._");
  readme = replaceSection(readme, "SKILLS", skillBadges(person.details.profile.skills ?? [], all));
  await writeFile(README, readme);

  console.log(`README updated: ${active.length} active projects.`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
