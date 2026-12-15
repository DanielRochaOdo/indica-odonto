# Valores manuais por mês

Um duplo clique em qualquer resultado mensal permite editar seu valor. Para um lançamento de origem, permanece a edição normal. Para um resultado calculado, inclusive “Aguardando dados”, “Revisar apuração” e “Sem base para apuração”, abre-se a edição de um valor manual explícito para aquele mês.

O usuário confirma em **Salvar valor manual**. Fechar ou cancelar não grava. O marcador **Manual** identifica o ajuste na tabela e no resumo do indicador. Clicar no marcador abre a mesma edição; **Usar cálculo automático** remove somente o ajuste do mês. A tela mostra a apuração e o diagnóstico sem esse ajuste, mantendo a causa de uma pendência disponível para revisão.

`indicator_value_overrides` guarda o ajuste separadamente de `indicator_measurements` e `indicator_rules`. A chave é indicador + mês. O banco registra as identidades autenticadas de criação/alteração e atualiza a versão temporal. A aplicação compara essa versão ao editar ou remover; um conflito preserva o preenchimento, apresenta o erro e exige recarregar a versão atual.

O cálculo usa o ajuste explícito naquele mês e propaga o valor para os indicadores e totais anuais que dependem dele. Os demais meses seguem suas regras existentes. Não há inferência de uma nova regra anual. Remover o ajuste faz a apuração usar os dados de origem atuais, incluindo eventuais pendências. A validação de regras circulares ignora os ajustes temporários para impedir que escondam uma configuração inválida.

A exportação mantém o valor exibido e registra um comentário na célula mensal quando há ajuste manual. A importação mantém os ajustes já confirmados, assim como mantém os resultados calculados. O contexto enviado ao Sprint Art usa o valor vigente do mês.

## Publicação

Aplicar `20261215000000_indicator_value_overrides.sql` no Supabase do painel (`biallwebhahoglhlzsan`) antes de publicar o frontend. A migration cria a tabela, as permissões e a função SQL de trigger `stamp_indicator_value_override`. Não cria ou altera Edge Functions. O carregamento falha explicitamente se a tabela estiver ausente ou indisponível.

Os testes cobrem limites de mês, dependências, restauração, erros de apuração, concorrência, identidade registrada pelo banco, permissões, exportação/importação e o valor enviado ao Sprint Art. Nenhum indicador real deve ser alterado para validar a publicação.

## Validação em 15/12/2026

A migration foi aplicada no projeto do painel. A consulta de conferência confirmou RLS, trigger de auditoria, permissões para usuários autenticados e bloqueio de leitura anônima. Nenhum valor manual real foi criado durante a validação.

A suíte completa passou com 170 testes. Após os últimos ajustes, os 33 testes de edição, migration e contexto do Sprint Art passaram, incluindo um novo caso para o marcador Manual. A verificação TypeScript e a compilação também passaram.

A conexão de controle do navegador foi bloqueada pela exigência de política de rede do aplicativo Codex. Por isso, a validação visual em navegador não foi concluída; os testes de interface foram executados em ambiente automatizado.

O deployment `dpl_9R2NpgkxdqLeK3X18ccZYBKx2cuu` foi publicado em `https://rmr.odontoart.com`. A conferência HTTP confirmou resposta 200, JavaScript com MIME correto e os comandos de salvar/restaurar no arquivo da área autenticada. Essa conferência não substitui um teste visual ou a gravação de um valor real.

## Abertura da edição

Selecionar uma linha atualiza somente as linhas cuja seleção mudou. Abrir ou fechar a janela mantém a tabela montada. A janela aparece antes de concluir a consulta ao banco.

A edição consulta apenas o indicador escolhido, seu valor manual naquele mês e a existência do período. Não recarrega lançamentos e regras de todo o painel. A consulta sempre confirma a versão atual do ajuste; falhas bloqueiam a edição e não são convertidas em ausência de valor. Uma mudança de unidade exige atualizar o painel. Fechar a janela cancela a leitura pendente.

A referência de apuração usa os dados já apresentados no painel e está identificada dessa forma na interface. Ela não substitui a leitura da versão atual do valor manual. O cálculo dessa referência avalia somente o mês escolhido e suas dependências, usando o mesmo motor do painel. As regras, a proteção por versão e a persistência permanecem iguais.

Em uma medição automatizada com 300 indicadores e 12 meses, o processamento da sequência de dois cliques e abertura caiu de 4.624 ms para 304 ms. A etapa do evento de duplo clique até montar a janela levou 11 ms. As formatações executadas na interação caíram de 7.804 para 17; o carregamento completo do painel deixou de ser chamado. Esses tempos medem JavaScript em jsdom, sem pintura do navegador ou latência de rede.

Esta correção não exige nova migration nem altera Edge Functions.

A validação da correção passou com 185 testes em 18 arquivos, verificação TypeScript e compilação. Os testes incluem seleção sem renderizar valores de outras linhas, abertura antes de terminar a leitura, cancelamento da consulta, versão atual do ajuste, falhas de leitura, mudança de unidade e equivalência entre apuração mensal isolada e apuração completa. A conexão do navegador continuou bloqueada pela exigência de política de rede do aplicativo Codex.
