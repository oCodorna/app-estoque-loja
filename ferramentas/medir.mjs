/** O que passa da largura: a tela inteira, uma tabela que precisa rolar para o lado, ou texto escondido num botão. */
export const medirCortes = (pagina) =>
  pagina.evaluate(() => {
    const achados = [];
    if (document.documentElement.scrollHeight > window.innerHeight + 1) achados.push('a janela inteira rola, além do conteúdo');
    const dentro = document.querySelector('dialog[open]') ?? document.querySelector('#conteudo');
    if (dentro && dentro.scrollWidth > dentro.clientWidth + 1) achados.push(`tela ${dentro.scrollWidth}>${dentro.clientWidth}`);
    for (const e of dentro?.querySelectorAll('.tabela-rolagem, button, select, td, th, strong') ?? []) {
      if (e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 0 && getComputedStyle(e).display !== 'inline') {
        achados.push(`${e.tagName.toLowerCase()}.${e.className} "${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 40)}" ${e.scrollWidth}>${e.clientWidth}`);
      }
    }
    for (const s of dentro?.querySelectorAll('select') ?? []) {
      const medida = document.createElement('canvas').getContext('2d');
      const estilo = getComputedStyle(s);
      medida.font = estilo.font;
      // 20: a setinha do campo.
      const cabe = s.clientWidth - parseFloat(estilo.paddingLeft) - parseFloat(estilo.paddingRight) - 20;
      const escolhido = s.selectedOptions[0]?.text ?? '';
      if (s.clientWidth > 0 && medida.measureText(escolhido).width > cabe) achados.push(`opção "${escolhido}" não cabe`);
    }
    return achados;
  });
