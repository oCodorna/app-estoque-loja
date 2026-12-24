// Só para testar-disco.mjs: finge que a pasta DISCO_PASTA é um disco com DISCO_MB livres. Carregado no Wine por LD_PRELOAD.
// Conta os blocos gravados por todos os processos num arquivo compartilhado (DISCO_CONTA, começa zerado).
// DISCO_MENTE=1: o sistema diz que há espaço de sobra, mas a gravação falha no limite.
// DISCO_PRESO=fim do caminho: esse arquivo não pode ser apagado (como se outro programa o usasse).
// DISCO_ILEGIVEL=fim do caminho: esse arquivo não abre para leitura nas primeiras DISCO_VEZES tentativas (antivírus).
// DISCO_RECUSA=nome: a pasta com esse nome não pode ser renomeada.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <sys/uio.h>
#include <sys/vfs.h>
#include <unistd.h>
#define REAL(nome) ({ static __typeof__(&nome) f; if (!f) f = dlsym(RTLD_NEXT, #nome); f; })

static long long *conta, limite;
static const char *pasta;
static size_t tam;
__attribute__((constructor)) static void comecar(void) {
  const char *c = getenv("DISCO_CONTA");
  pasta = getenv("DISCO_PASTA");
  if (!c || !pasta) return;
  int fd = open(c, O_RDWR);
  if (fd < 0) return;
  tam = strlen(pasta);
  limite = atoll(getenv("DISCO_MB")) * 1048576;
  void *m = mmap(0, 16, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
  close(fd);
  if (m != MAP_FAILED) conta = m;
}
static int dentro(int fd) {
  char nome[64], alvo[4096];
  if (!conta) return 0;
  snprintf(nome, sizeof nome, "/proc/self/fd/%d", fd);
  ssize_t n = readlink(nome, alvo, sizeof alvo - 1);
  if (n < 0) return 0;
  alvo[n] = 0;
  return !strncmp(alvo, pasta, tam) && (!alvo[tam] || alvo[tam] == '/');
}
static int caminhoDentro(const char *p, char *real) {
  char pai[4096];
  if (!conta || strlen(p) >= sizeof pai) return 0;
  strcpy(pai, p);
  char *b = strrchr(pai, '/');
  if (b) *b = 0; else strcpy(pai, ".");
  if (!realpath(*pai ? pai : "/", real)) return 0;
  return !strncmp(real, pasta, tam) && (!real[tam] || real[tam] == '/');
}
static long long blocos(int fd) { struct stat s; return fstat(fd, &s) ? 0 : (long long)s.st_blocks * 512; }
static int cabe(size_t n) { if (*conta + (long long)n <= limite) return 1; errno = ENOSPC; return 0; }
#define GRAVAR(n, chamada) \
  if (!dentro(fd)) return chamada; \
  if (!cabe(n)) return -1; \
  long long antes = blocos(fd); ssize_t r = chamada; \
  __sync_fetch_and_add(conta, blocos(fd) - antes); return r;

ssize_t write(int fd, const void *b, size_t n) { GRAVAR(n, REAL(write)(fd, b, n)) }
ssize_t pwrite(int fd, const void *b, size_t n, off_t o) { GRAVAR(n, REAL(pwrite)(fd, b, n, o)) }
ssize_t pwrite64(int fd, const void *b, size_t n, off64_t o) { GRAVAR(n, REAL(pwrite64)(fd, b, n, o)) }
ssize_t writev(int fd, const struct iovec *v, int c) {
  size_t n = 0; for (int i = 0; i < c; i++) n += v[i].iov_len;
  GRAVAR(n, REAL(writev)(fd, v, c))
}
int ftruncate(int fd, off_t t) { GRAVAR(0, REAL(ftruncate)(fd, t)) }
int ftruncate64(int fd, off64_t t) { GRAVAR(0, REAL(ftruncate64)(fd, t)) }
static void soltar(const char *p) {
  struct stat s; char real[4096];
  if (caminhoDentro(p, real) && !lstat(p, &s) && S_ISREG(s.st_mode) && s.st_nlink == 1) __sync_fetch_and_sub(conta, (long long)s.st_blocks * 512);
}
static int termina(const char *p, const char *variavel) {
  const char *f = getenv(variavel);
  return f && *f && strlen(p) >= strlen(f) && !strcmp(p + strlen(p) - strlen(f), f);
}
static int recusarLeitura(const char *p, int modo) {
  if (!conta || (modo & O_ACCMODE) != O_RDONLY || !termina(p, "DISCO_ILEGIVEL") || __sync_fetch_and_add(conta + 1, 1) >= atoll(getenv("DISCO_VEZES"))) return 0;
  errno = EACCES;
  return 1;
}
#define ABRIR(nome) int nome(const char *p, int modo, ...) { \
  va_list v; va_start(v, modo); int m = va_arg(v, int); va_end(v); \
  return recusarLeitura(p, modo) ? -1 : REAL(nome)(p, modo, m); }
ABRIR(open)
ABRIR(open64)
int unlink(const char *p) { if (termina(p, "DISCO_PRESO")) { errno = EACCES; return -1; } soltar(p); return REAL(unlink)(p); }
int rename(const char *de, const char *para) {
  const char *recusa = getenv("DISCO_RECUSA"), *nome = strrchr(de, '/');
  if (recusa && *recusa && nome && !strcmp(nome + 1, recusa)) { errno = EACCES; return -1; }
  soltar(para);
  return REAL(rename)(de, para);
}
#define LIVRE \
  if (!r && dentro(fd) && !getenv("DISCO_MENTE")) { long long l = limite - *conta; if (l < 0) l = 0; s->f_bavail = s->f_bfree = l / s->f_bsize; } \
  return r;
int fstatfs(int fd, struct statfs *s) { int r = REAL(fstatfs)(fd, s); LIVRE }
int fstatfs64(int fd, struct statfs64 *s) { int r = REAL(fstatfs64)(fd, s); LIVRE }
