# Informações por indicador e mês

O ícone de informação fica acima do marcador de meta. Ambos usam as mesmas dimensões visuais; o marcador fica na metade inferior da área à direita do valor.

O modal carrega a informação do indicador e mês escolhidos, incluindo resultados calculados e meses ainda sem valor. A gravação ocorre somente no botão **OK**. Digitar, sair do campo, pressionar Enter, cancelar ou fechar não grava o texto. Para remover uma informação, apague o conteúdo e confirme em OK.

A tabela `public.indicator_notes` mantém um texto por indicador e mês, com chaves estrangeiras para `indicators` e `periods`. As informações não alteram lançamentos, fórmulas do legado ou regras de apuração. Usuários autenticados têm o mesmo escopo compartilhado das demais tabelas do painel; usuários anônimos não têm acesso.

Cada abertura busca a versão atual no banco. Falhas de leitura bloqueiam a edição e permitem uma nova tentativa explícita. Falhas de gravação mantêm o rascunho e apresentam o erro, com indicador e mês registrados no diagnóstico. Alterações simultâneas são detectadas pelo `updated_at`; uma inserção concorrente é detectada pela chave única. A aplicação não sobrescreve a informação que mudou durante a edição.

O estado de abertura fica separado do componente da tabela. Abrir ou fechar as informações não renderiza novamente os valores nem altera o indicador selecionado no resumo. O modal aparece durante a consulta ao banco e permite fechar enquanto carrega. O botão OK continua aguardando a confirmação da gravação antes de fechar.

Migration: `20261214010000_indicator_notes.sql`, aplicada no banco Supabase vinculado em 14/12/2026. Ela cria a tabela, permissões, políticas, o trigger e a função SQL `set_indicator_note_updated_at()`, que preserva a data de criação e atualiza a versão temporal no banco. Também solicita a atualização do cache de esquema do PostgREST. Nenhuma Function é criada ou alterada fora da migration.

Os testes cobrem o salvamento somente em OK, cancelamento, falhas com preservação do rascunho, conflitos concorrentes, isolamento entre meses, integridade das relações e permissões em PostgreSQL local.
