const LADO_MAXIMO = 800;
const BYTES_MAXIMOS = 300 * 1024;

/** Reduz a foto da câmera para caber no banco. Devolve "data:image/jpeg;base64,...". */
export async function reduzirFoto(arquivo: File): Promise<string> {
  const endereco = URL.createObjectURL(arquivo);
  try {
    const imagem = new Image();
    imagem.src = endereco;
    await imagem.decode();
    const escala = Math.min(1, LADO_MAXIMO / Math.max(imagem.naturalWidth, imagem.naturalHeight));
    const quadro = document.createElement('canvas');
    quadro.width = Math.max(1, Math.round(imagem.naturalWidth * escala));
    quadro.height = Math.max(1, Math.round(imagem.naturalHeight * escala));
    const pincel = quadro.getContext('2d');
    if (!pincel) throw new Error('Sem canvas');
    pincel.fillStyle = '#fff'; // PNG transparente não vira fundo preto
    pincel.fillRect(0, 0, quadro.width, quadro.height);
    pincel.drawImage(imagem, 0, 0, quadro.width, quadro.height);
    for (const qualidade of [0.85, 0.7, 0.5, 0.3]) {
      const dados = quadro.toDataURL('image/jpeg', qualidade);
      if ((dados.length - dados.indexOf(',')) * 0.75 <= BYTES_MAXIMOS) return dados;
    }
    throw new Error('Foto grande demais');
  } finally {
    URL.revokeObjectURL(endereco);
  }
}
