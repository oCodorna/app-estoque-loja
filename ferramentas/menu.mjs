// O menu tem telas sempre à vista e grupos que abrem uma gaveta. Estas funções acham a tela onde ela estiver.
const nav = (pagina) => pagina.getByRole('navigation', { name: 'Menu principal' });

/** Clica na tela do menu pelo nome, abrindo a gaveta do grupo se precisar. */
export async function irPeloMenu(pagina, nome) {
  const link = nav(pagina).getByRole('link', { name: nome, exact: true });
  if ((await link.count()) === 0) {
    for (const grupo of await nav(pagina).locator('button[aria-expanded]').all()) {
      if ((await grupo.getAttribute('aria-expanded')) === 'false') await grupo.click();
      if ((await link.count()) > 0) break;
    }
  }
  await link.click();
}

/** Nomes de todas as telas do menu, na ordem. */
export async function telasDoMenu(pagina) {
  const nomes = await nav(pagina).locator('.menu-rolagem a').allInnerTexts();
  const grupos = nav(pagina).locator('button[aria-expanded]');
  for (let i = 0; i < (await grupos.count()); i++) {
    await grupos.nth(i).click();
    nomes.push(...(await nav(pagina).locator('.menu-gaveta a').allInnerTexts()));
    await grupos.nth(i).click();
  }
  return nomes.map((n) => n.trim());
}
