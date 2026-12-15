# AGENTS.md

## Peneira antes de editar
Comece dizendo **“Estou passando na peneira”**. Antes da primeira alteração:

1. Rode `git grep -n -I -F -e "<termo-da-regra>" --`. Encontre a implementação atual, seus consumidores e testes. Registre qual arquivo é o dono da regra e quais fluxos são afetados.
2. Reproduza o erro com um teste focado e dados fictícios. Se não der para reproduzir, registre o impedimento em vez de inventar uma prova.
3. Reuse a regra existente. Não crie lógica paralela nem reative código legado para fazer o teste passar.
4. Rode o mesmo teste após corrigir e um teste de um fluxo vizinho. Registre os resultados e arquivos afetados no PR; rode os checks do repositório antes de pedir merge.

A frase é um aviso, não substitui evidência nem autoriza publicação.
