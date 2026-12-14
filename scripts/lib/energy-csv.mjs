// UTF-8 BOM and Excel formula guards also apply to text from public source indexes.
const cell=v=>'"'+String(v).replace(/^[\s\uFEFF]*[=+@-]/,x=>"'"+x).replaceAll('"','""')+'"'
export const csv=rows=>'\ufeff'+rows.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n'
