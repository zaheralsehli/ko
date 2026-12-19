import { zipSync, strToU8 } from "fflate";

const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const main = "application/vnd.openxmlformats-officedocument.spreadsheetml";
const esc = v => String(v ?? "").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,"")
  .replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
function col(n) {
  let s="";
  for (;n>0;n=Math.floor((n-1)/26)) s=String.fromCharCode(65+(n-1)%26)+s;
  return s;
}
const fills = ["none","gray125","FF221C18","FFEDDDBE","FFF8F4EB"];
const styles = `<styleSheet xmlns="${ns}">
<fonts count="3">${["FF221C18","FFFFE6B0","FF221C18"].map((color,i)=>`<font>${i?"<b/>":""}<sz val="${i===1?14:11}"/><color rgb="${color}"/><name val="Arial"/></font>`).join("")}</fonts>
<fills count="5">${fills.map((f,i)=>i<2?`<fill><patternFill patternType="${f}"/></fill>`:`<fill><patternFill patternType="solid"><fgColor rgb="${f}"/><bgColor indexed="64"/></patternFill></fill>`).join("")}</fills>
<borders count="1"><border/></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="6">${[[0,0,0],[1,2,0],[2,3,0],[0,4,0],[0,0,4],[0,4,4]].map(([font,fill,num])=>
  `<xf numFmtId="${num}" fontId="${font}" fillId="${fill}" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1" applyFont="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>`).join("")}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function worksheet({name,headers,rows},context) {
  const end=col(headers.length);
  const title="KO Fighters   •   "+name+"   |   "+context+"   |   ل.س جديدة";
  function row(values,r) {
    return `<row r="${r}" ht="${r===1?34:23}" customHeight="1">${values.map((v,i)=>{
      const ref=col(i+1)+r;
      if(typeof v==="number"){
        if(!Number.isFinite(v)) throw Error("Invalid report amount");
        return `<c r="${ref}" s="${4+r%2}"><v>${v.toFixed(2)}</v></c>`;
      }
      // Never interpret user-entered names or descriptions as Excel formulas.
      return `<c r="${ref}" s="${r<=2?r:r%2?3:0}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
    }).join("")}</row>`;
  }
  return `<worksheet xmlns="${ns}"><sheetViews><sheetView workbookViewId="0" rightToLeft="1" showGridLines="0"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
  <cols>${headers.map((h,i)=>`<col min="${i+1}" max="${i+1}" width="${h==="البيان"?50:i===0?36:Math.max(h.length+6,23)}" customWidth="1"/>`).join("")}</cols>
  <sheetData>${row([title],1)}${row(headers,2)}${rows.map((v,i)=>row(v,i+3)).join("")}</sheetData>
  <autoFilter ref="A2:${end}${rows.length+2}"/><mergeCells count="1"><mergeCell ref="A1:${end}1"/></mergeCells>
  <pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`;
}

export function workbook(sheets,context) {
  const files={};
  const add=(path,xml)=>{files[path]=strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+xml);};
  const links=items=>`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.map(([type,target],i)=>`<Relationship Id="rId${i+1}" Type="${rel}/${type}" Target="${target}"/>`).join("")}</Relationships>`;
  const paths=sheets.map((_,i)=>"worksheets/sheet"+(i+1)+".xml");
  add("[Content_Types].xml",`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${main}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${main}.styles+xml"/>${paths.map(path=>`<Override PartName="/xl/${path}" ContentType="${main}.worksheet+xml"/>`).join("")}</Types>`);
  add("_rels/.rels",links([["officeDocument","xl/workbook.xml"]]));
  add("xl/_rels/workbook.xml.rels",links([...paths.map(p=>["worksheet",p]),["styles","styles.xml"]]));
  add("xl/styles.xml",styles);
  add("xl/workbook.xml",`<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets>${sheets.map((s,i)=>`<sheet name="${esc(s.name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join("")}</sheets></workbook>`);
  sheets.forEach((s,i)=>add("xl/"+paths[i],worksheet(s,context)));
  return zipSync(files,{level:3});
}

export function download(sheets,context,file) {
  return new Response(workbook(sheets,context),{headers:{
    "Content-Type":main+".sheet","Content-Disposition":'attachment; filename="KO-'+file+'.xlsx"',
    "Cache-Control":"private, no-store"
  }});
}
