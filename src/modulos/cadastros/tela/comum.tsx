import './cadastros.css';

/** Quantos produtos usam. Zero fica apagado: é o que pode ser desativado sem pensar. */
export const Quantos = ({ n }: { n: number }) => <span className={n === 0 ? 'cadastros-nenhum' : undefined}>{n}</span>;
