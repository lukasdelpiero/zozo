// Planilhas da fatura (js/core/planilha.ts): CSV protegido contra fórmulas e XLSX montado sem biblioteca.
//   node --test ui/tests
import test from "node:test";
import assert from "node:assert/strict";
import { carregar } from "./carregar.mjs";

const { Z } = carregar();
const P = Z.planilha;
const texto = (b) => new TextDecoder().decode(b);

test("planilha: CSV com ponto e vírgula, BOM, vírgula decimal e texto que começa com fórmula neutralizado", () => {
  const c = P.csv([["Data", "Descrição", "Valor"], ["01/12/2026", "=HYPERLINK(\"x\")", -12.5], ["02/12/2026", "a;b", 3], ["", " +1", null]]);
  assert.ok(c.startsWith("\ufeffData;Descrição;Valor\r\n"));
  assert.match(c, /01\/12\/2026;"'=HYPERLINK\(""x""\)";-12,50/);
  assert.match(c, /"a;b";3,00/);
  assert.match(c, /;' \+1;/);
});

test("planilha: CRC-32 confere com o valor de referência", () => {
  assert.equal(P.crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
});

test("planilha: XLSX é um zip com as partes do OOXML; texto nunca vira fórmula e é escapado", () => {
  const b = P.xlsx([["Descrição", "Valor"], ["=1+1", 10.5], ["<b>&\"</b>", -3], ["sem\u0007controle", null]], "Fatura: dez/2026");
  assert.deepEqual([...b.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04]);                 // PK\3\4
  const t = texto(b);
  for (const parte of ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/worksheets/sheet1.xml", "xl/styles.xml"]) assert.ok(t.includes(parte), parte);
  assert.ok(!t.includes("<f>"));                                                     // nenhuma fórmula
  assert.ok(t.includes("<t xml:space=\"preserve\">=1+1</t>"));                       // texto puro
  assert.ok(t.includes("&lt;b&gt;&amp;&quot;&lt;/b&gt;"));
  assert.ok(t.includes(">semcontrole<"));                                           // caractere de controle sai do XML
  assert.ok(t.includes("<v>10.5</v>") && t.includes("<v>-3</v>"));
  assert.ok(t.includes("name=\"Fatura  dez 2026\""));                                // : e / saem do nome da aba
  // fim do diretório central: 6 arquivos
  const fim = b.length - 22, v = new DataView(b.buffer, b.byteOffset);
  assert.equal(v.getUint32(fim, true), 0x06054b50);
  assert.equal(v.getUint16(fim + 10, true), 6);
});
