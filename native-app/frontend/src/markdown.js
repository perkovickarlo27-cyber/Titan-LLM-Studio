function escapeHtml(value=''){
  return String(value).replace(/[&<>"']/g,character=>({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[character]));
}

function safeHttpUrl(value){
  try{
    const url=new URL(value);
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.href.length>2048)return null;
    return url.href;
  }catch{
    return null;
  }
}

function renderInline(value=''){
  const placeholders=[];
  const reserve=html=>{
    const token=`\u0000TITANMD${placeholders.length}\u0000`;
    placeholders.push(html);
    return token;
  };
  let source=String(value);
  // Inline code is reserved first so links or emphasis inside it remain literal.
  source=source.replace(/`([^`\n]+)`/g,(_,code)=>reserve(`<code>${escapeHtml(code)}</code>`));
  source=source.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g,(_,label,href)=>{
    const safe=safeHttpUrl(href);
    if(!safe)return label;
    return reserve(`<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`);
  });
  let html=escapeHtml(source)
    .replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>')
    .replace(/~~(.+?)~~/g,'<del>$1</del>')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g,'$1<em>$2</em>');
  return html.replace(/\u0000TITANMD(\d+)\u0000/g,(_,index)=>placeholders[Number(index)]??'');
}

function parseTableRow(line){
  return line.trim().replace(/^\|/,'').replace(/\|$/,'').split('|').map(cell=>cell.trim());
}

function isTableSeparator(line){
  const cells=parseTableRow(line);
  return cells.length>1&&cells.every(cell=>/^:?-{3,}:?$/.test(cell));
}

function isBlockStart(lines,index){
  const line=lines[index]||'';
  return /^\s*```/.test(line)
    || /^#{1,6}\s+/.test(line)
    || /^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)
    || /^\s*>/.test(line)
    || /^\s*(?:[-+*]|\d+\.)\s+/.test(line)
    || (index+1<lines.length&&line.includes('|')&&isTableSeparator(lines[index+1]));
}

/**
 * Render a deliberately conservative Markdown subset.
 * Raw HTML is always escaped and hyperlinks are limited to HTTP(S).
 */
export function renderMarkdown(markdown=''){
  const lines=String(markdown).replace(/\r\n?/g,'\n').split('\n');
  const output=[];
  let index=0;
  while(index<lines.length){
    const line=lines[index];
    if(!line.trim()){index++;continue;}

    const fence=line.match(/^\s*```\s*([A-Za-z0-9_+-]{0,32})\s*$/);
    if(fence){
      const language=fence[1].toLowerCase();
      index++;
      const code=[];
      while(index<lines.length&&!/^\s*```\s*$/.test(lines[index])){
        code.push(lines[index]);
        index++;
      }
      if(index<lines.length)index++;
      const langClass=language?` language-${language}`:'';
      const langAttr=language?` data-language="${language.toUpperCase()}"`:'';
      output.push(`<pre class="code-block${langClass}"${langAttr}><code>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }

    const heading=line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if(heading){
      const level=heading[1].length;
      output.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
      index++;
      continue;
    }

    if(/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)){
      output.push('<hr>');
      index++;
      continue;
    }

    if(index+1<lines.length&&line.includes('|')&&isTableSeparator(lines[index+1])){
      const headers=parseTableRow(line);
      const alignments=parseTableRow(lines[index+1]).map(cell=>cell.startsWith(':')&&cell.endsWith(':')?'center':cell.endsWith(':')?'right':cell.startsWith(':')?'left':'');
      index+=2;
      const rows=[];
      while(index<lines.length&&lines[index].includes('|')&&lines[index].trim()){
        rows.push(parseTableRow(lines[index]));
        index++;
      }
      const renderCell=(cell,tag,column)=>{
        const alignment=alignments[column];
        const style=alignment?` style="text-align:${alignment}"`:'';
        return `<${tag}${style}>${renderInline(cell)}</${tag}>`;
      };
      output.push(`<div class="markdown-table-wrap"><table><thead><tr>${headers.map((cell,column)=>renderCell(cell,'th',column)).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${headers.map((_,column)=>renderCell(row[column]??'','td',column)).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }

    if(/^\s*>/.test(line)){
      const quote=[];
      while(index<lines.length&&/^\s*>/.test(lines[index])){
        quote.push(lines[index].replace(/^\s*>\s?/,''));
        index++;
      }
      output.push(`<blockquote>${quote.map(renderInline).join('<br>')}</blockquote>`);
      continue;
    }

    const listMatch=line.match(/^\s*([-+*]|\d+\.)\s+(.+)$/);
    if(listMatch){
      const ordered=/^\d+\./.test(listMatch[1]);
      const tag=ordered?'ol':'ul';
      const items=[];
      while(index<lines.length){
        const item=lines[index].match(/^\s*([-+*]|\d+\.)\s+(.+)$/);
        if(!item||(/^\d+\./.test(item[1]))!==ordered)break;
        items.push(`<li>${renderInline(item[2])}</li>`);
        index++;
      }
      output.push(`<${tag}>${items.join('')}</${tag}>`);
      continue;
    }

    const paragraph=[line];
    index++;
    while(index<lines.length&&lines[index].trim()&&!isBlockStart(lines,index)){
      paragraph.push(lines[index]);
      index++;
    }
    output.push(`<p>${paragraph.map(renderInline).join('<br>')}</p>`);
  }
  return output.join('\n');
}
