/* =============================================================
   ZoZo — Planilhas (CSV e XLSX) geradas no próprio navegador, sem biblioteca
   CSV: separador ";" (Excel em português), BOM UTF-8 e texto protegido contra fórmulas (=, +, -, @, tab, CR).
   XLSX: o mínimo do formato OOXML (zip sem compressão + CRC-32). Texto vai como "inlineStr", que o Excel
   nunca interpreta como fórmula; número vai como número. Nada sai do aparelho.
   TypeScript: tipos em src/globais.d.ts (ZoZoPlanilha).
   ============================================================= */
(function (ZoZo: ZoZoGlobal) {
  "use strict";

  /* ---------------- CSV ---------------- */
  function textoCsv(v: unknown): string {
    let t = String(v === null || v === undefined ? "" : v);
    if (/^\s*[=+\-@\t\r]/.test(t)) t = "'" + t;
    return /[;"\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }
  /** Números ficam com vírgula decimal (gerados aqui, nunca vindos do usuário) */
  const numeroCsv = (n: number) => (Number.isFinite(n) ? n.toFixed(2).replace(".", ",") : "");
  function csv(linhas: CelulaPlanilha[][]): string {
    return "﻿" + linhas.map((l) => l.map((c) => (typeof c === "number" ? numeroCsv(c) : textoCsv(c))).join(";")).join("\r\n");
  }

  /* ---------------- XLSX ---------------- */
  const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
    // caracteres de controle não existem em XML 1.0
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "");
  function coluna(i: number): string {
    let s = "", n = i + 1;
    while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }
  function planilhaXml(linhas: CelulaPlanilha[][]): string {
    const corpo = linhas.map((l, li) => "<row r=\"" + (li + 1) + "\">" + l.map((c, ci) => {
      const ref = coluna(ci) + (li + 1);
      // 1ª linha em negrito (estilo 1); números com duas casas (estilo 2)
      if (typeof c === "number") return Number.isFinite(c) ? "<c r=\"" + ref + "\" s=\"2\"><v>" + c + "</v></c>" : "<c r=\"" + ref + "\"/>";
      const t = String(c === null || c === undefined ? "" : c);
      return "<c r=\"" + ref + "\" t=\"inlineStr\"" + (li === 0 ? " s=\"1\"" : "") + "><is><t xml:space=\"preserve\">" + xml(t) + "</t></is></c>";
    }).join("") + "</row>").join("");
    const larguras = (linhas[0] || []).map((_c, i) => {
      const max = Math.min(60, Math.max(8, ...linhas.map((l) => String(l[i] === undefined || l[i] === null ? "" : l[i]).length + 2)));
      return "<col min=\"" + (i + 1) + "\" max=\"" + (i + 1) + "\" width=\"" + max + "\" customWidth=\"1\"/>";
    }).join("");
    return "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>"
      + "<worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\">"
      + (larguras ? "<cols>" + larguras + "</cols>" : "") + "<sheetData>" + corpo + "</sheetData></worksheet>";
  }
  const ESTILOS = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>"
    + "<styleSheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\">"
    + "<numFmts count=\"1\"><numFmt numFmtId=\"164\" formatCode=\"#,##0.00\"/></numFmts>"
    + "<fonts count=\"2\"><font><sz val=\"11\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"11\"/><name val=\"Calibri\"/></font></fonts>"
    + "<fills count=\"2\"><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill></fills>"
    + "<borders count=\"1\"><border><left/><right/><top/><bottom/><diagonal/></border></borders>"
    + "<cellStyleXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs>"
    + "<cellXfs count=\"3\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\"/>"
    + "<xf numFmtId=\"0\" fontId=\"1\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyFont=\"1\"/>"
    + "<xf numFmtId=\"164\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyNumberFormat=\"1\"/></cellXfs>"
    + "<cellStyles count=\"1\"><cellStyle name=\"Normal\" xfId=\"0\" builtinId=\"0\"/></cellStyles>"
    + "</styleSheet>";

  /** CRC-32 (o mesmo do zip) */
  let tabela: Uint32Array | null = null;
  function crc32(b: Uint8Array): number {
    if (!tabela) {
      tabela = new Uint32Array(256);
      for (let n = 0; n < 256; n += 1) { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tabela[n] = c >>> 0; }
    }
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i += 1) c = tabela[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  /** Zip sem compressão (método 0): o bastante para um XLSX pequeno */
  function zip(arquivos: Array<{ nome: string; conteudo: string }>): Uint8Array {
    const enc = new TextEncoder();
    const partes: Uint8Array[] = [], central: Uint8Array[] = [];
    let pos = 0;
    const u16 = (v: DataView, o: number, n: number) => v.setUint16(o, n, true);
    const u32 = (v: DataView, o: number, n: number) => v.setUint32(o, n >>> 0, true);
    for (const a of arquivos) {
      const nome = enc.encode(a.nome), dados = enc.encode(a.conteudo), crc = crc32(dados);
      const local = new Uint8Array(30 + nome.length), lv = new DataView(local.buffer);
      u32(lv, 0, 0x04034b50); u16(lv, 4, 20); u16(lv, 6, 0x0800); u16(lv, 8, 0); u16(lv, 10, 0); u16(lv, 12, 0x21);
      u32(lv, 14, crc); u32(lv, 18, dados.length); u32(lv, 22, dados.length); u16(lv, 26, nome.length); u16(lv, 28, 0);
      local.set(nome, 30);
      const cab = new Uint8Array(46 + nome.length), cv = new DataView(cab.buffer);
      u32(cv, 0, 0x02014b50); u16(cv, 4, 20); u16(cv, 6, 20); u16(cv, 8, 0x0800); u16(cv, 10, 0); u16(cv, 12, 0); u16(cv, 14, 0x21);
      u32(cv, 16, crc); u32(cv, 20, dados.length); u32(cv, 24, dados.length); u16(cv, 28, nome.length);
      u16(cv, 30, 0); u16(cv, 32, 0); u16(cv, 34, 0); u16(cv, 36, 0); u32(cv, 38, 0); u32(cv, 42, pos);
      cab.set(nome, 46);
      partes.push(local, dados); central.push(cab);
      pos += local.length + dados.length;
    }
    const tamCentral = central.reduce((s, c) => s + c.length, 0);
    const fim = new Uint8Array(22), fv = new DataView(fim.buffer);
    u32(fv, 0, 0x06054b50); u16(fv, 4, 0); u16(fv, 6, 0); u16(fv, 8, arquivos.length); u16(fv, 10, arquivos.length);
    u32(fv, 12, tamCentral); u32(fv, 16, pos); u16(fv, 20, 0);
    const tudo = partes.concat(central, [fim]);
    const saida = new Uint8Array(tudo.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of tudo) { saida.set(p, o); o += p.length; }
    return saida;
  }
  /** Nome da aba: até 31 caracteres, sem : \ / ? * [ ] */
  const nomeAba = (s: string) => (s.replace(/[:\\/?*[\]]/g, " ").trim().slice(0, 31) || "Planilha");
  function xlsx(linhas: CelulaPlanilha[][], aba: string): Uint8Array {
    const X = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>";
    return zip([
      { nome: "[Content_Types].xml", conteudo: X + "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">"
        + "<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>"
        + "<Default Extension=\"xml\" ContentType=\"application/xml\"/>"
        + "<Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/>"
        + "<Override PartName=\"/xl/worksheets/sheet1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>"
        + "<Override PartName=\"/xl/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml\"/></Types>" },
      { nome: "_rels/.rels", conteudo: X + "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">"
        + "<Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>" },
      { nome: "xl/workbook.xml", conteudo: X + "<workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" "
        + "xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets><sheet name=\"" + xml(nomeAba(aba)) + "\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>" },
      { nome: "xl/_rels/workbook.xml.rels", conteudo: X + "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">"
        + "<Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet1.xml\"/>"
        + "<Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/></Relationships>" },
      { nome: "xl/worksheets/sheet1.xml", conteudo: planilhaXml(linhas) },
      { nome: "xl/styles.xml", conteudo: ESTILOS },
    ]);
  }

  ZoZo.planilha = { csv, xlsx, crc32 };
})(window.ZoZo);
