/**
 * O programa distingue o leitor da pessoa pelo intervalo entre as teclas (`timeStamp` dos eventos). Com a hora de verdade, num
 * computador ocupado o teclado de mentira para no meio do código, e a leitura vira digitação. Aqui cada evento vem 1 ms depois do
 * anterior, sempre. Quem precisa de uma pausa da pessoa diz isso com passarTempo().
 */
let agora = 1_000_000;
const horas = new WeakMap<Event, number>();

export function passarTempo(ms: number): void {
  agora += ms;
}

export function usarRelogioDosEventos(): void {
  Object.defineProperty(Event.prototype, 'timeStamp', {
    configurable: true,
    get(this: Event) {
      let hora = horas.get(this);
      if (hora === undefined) {
        agora += 1;
        hora = agora;
        horas.set(this, hora);
      }
      return hora;
    },
  });
}
