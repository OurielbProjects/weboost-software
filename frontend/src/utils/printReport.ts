// Export PDF : on compose une page de rapport propre et on ouvre l'impression du navigateur
// (« Enregistrer en PDF »). Pas de dépendance, rendu net, texte sélectionnable.

export interface ReportSection {
  title: string;
  subtitle?: string;
  color?: string;
  summary?: string;
  highlights?: string[];
  table?: { head: string[]; rows: (string | number)[][] };
}

const esc = (s: any) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function printReport(title: string, sections: ReportSection[]) {
  const date = new Date().toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  @page { size: A4; margin: 16mm 14mm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #0f172a; font-size: 11.5pt; line-height: 1.5; margin: 0; }
  header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 3px solid #06b6d4; padding-bottom: 10px; margin-bottom: 18px; }
  h1 { font-size: 20pt; margin: 0; }
  .brand { font-weight: 900; letter-spacing: .2em; color: #0891b2; font-size: 10pt; }
  .date { color: #64748b; font-size: 9.5pt; }
  section { break-inside: avoid; border: 1px solid #e2e8f0; border-left: 5px solid var(--c); border-radius: 10px; padding: 12px 14px; margin-bottom: 12px; }
  h2 { font-size: 13pt; margin: 0; }
  .sub { color: #64748b; font-size: 9.5pt; margin-bottom: 6px; }
  p { margin: 6px 0; white-space: pre-line; }
  ul { margin: 6px 0 0; padding-left: 18px; }
  li { margin: 2px 0; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 10pt; }
  th { text-align: left; color: #475569; border-bottom: 1px solid #cbd5e1; padding: 4px 6px; }
  td { border-bottom: 1px solid #f1f5f9; padding: 4px 6px; }
</style></head><body>
<header><div><div class="brand">WEBOOST</div><h1>${esc(title)}</h1></div><div class="date">${esc(date)}</div></header>
${sections.map((s) => `<section style="--c:${esc(s.color || '#06b6d4')}">
  <h2>${esc(s.title)}</h2>${s.subtitle ? `<div class="sub">${esc(s.subtitle)}</div>` : ''}
  ${s.summary ? `<p>${esc(s.summary)}</p>` : ''}
  ${s.highlights?.length ? `<ul>${s.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
  ${s.table ? `<table><thead><tr>${s.table.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${s.table.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : ''}
</section>`).join('')}
</body></html>`;

  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(frame);
  const doc = frame.contentWindow!.document;
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    frame.contentWindow!.focus();
    frame.contentWindow!.print();
    setTimeout(() => frame.remove(), 1500);
  }, 250);
}
