# Integração com Sprint Art

O botão **+** à esquerda do valor mensal abre o formulário real de projetos do Sprint Art. O usuário permanece no painel após salvar e recebe um link para o projeto. O mesmo botão lista todos os projetos acessíveis associados ao indicador e ao mês.

O **+** fica laranja quando existe ao menos um projeto acessível vinculado ao indicador e mês. O ícone de informações fica laranja quando há uma nota salva naquele período. Os destaques são consultados ao carregar a página, ao voltar para a janela e após salvar/remover uma nota ou criar um projeto. Uma falha na consulta aparece no painel e não é apresentada como ausência de registros.

## Comportamento e identidade

- O servidor do painel lê e calcula o indicador com a sessão autenticada. O navegador envia somente o identificador do indicador e o mês.
- O projeto guarda o nome, valor, unidade, situação dos dados, período e data da leitura como histórico. O mês de planejamento e o prazo continuam sendo campos próprios do projeto.
- Dados ausentes ou inválidos mantêm essa situação e seu diagnóstico. Nunca viram zero.
- O login **Entrar com Sprint Art** usa OAuth/OIDC com PKCE. O identificador do usuário vem da identidade verificada pelo Supabase. Não há associação de usuários por um e-mail recebido do navegador.
- O Supabase pode vincular a identidade a uma conta existente com o mesmo e-mail confirmado. O hook `hook_sprintart_existing_users` bloqueia somente a criação automática de uma conta nova pelo provedor Sprint Art. Os demais meios de cadastro mantêm suas regras.
- Uma autorização assinada de 30 minutos permite apenas operações de projetos. Ela é enviada ao iframe por `postMessage`, com validação de origem, janela e canal. Não há token na URL.
- O formulário incorporado não depende de cookies de terceiros ou de uma sessão local do iframe.
- As políticas RLS do Sprint Art continuam valendo. A Function valida a identidade e chama a função SQL com o usuário validado. O executor SQL não pode fazer login nem ignorar RLS; o navegador não pode executar essa função diretamente.

## Persistência e falhas

A criação do projeto, responsáveis, departamentos, notificações e vínculo ocorre em uma transação. Se uma etapa falhar, a transação inteira é desfeita. O identificador da solicitação é mantido durante uma nova tentativa. Repetir uma solicitação idêntica retorna o projeto já criado. Conteúdo diferente com a mesma solicitação é recusado com uma mensagem explícita.

Não há nova tentativa automática de gravação. O formulário mantém o rascunho após uma falha, mostra a causa disponível e permite nova tentativa pelo usuário. Solicitações HTTP têm prazo máximo; perder a resposta não comprova que o banco recusou a gravação. O controle de duplicidade cobre esse caso. Ao atualizar a autorização, o formulário mantém os campos e bloqueia a gravação até os novos dados serem validados. Se o valor mudou depois de uma gravação cuja resposta se perdeu, consulte a lista de projetos antes de abrir outro formulário.

Os erros de backend registram ação, usuário, indicador, período e referência da requisição, sem registrar tokens. Falhas de autenticação, configuração e dados não são substituídas por valores aparentando sucesso.

## Bancos, migrations e Function

| Repositório | Projeto Supabase | Migration |
|---|---|---|
| odontoart-indica | biallwebhahoglhlzsan | `20261214030000_sprintart_existing_users.sql` |
| sprint-art | jnpgelrbnjsiwmzzdqzh | `20261214020000_indicator_projects.sql` |
| sprint-art | jnpgelrbnjsiwmzzdqzh | `20261214021000_project_gateway_permissions.sql` |
| sprint-art | jnpgelrbnjsiwmzzdqzh | `20261214040000_indicator_project_presence.sql` |

No Sprint Art, as tabelas novas são `projeto_indicadores` e `project_creation_requests`. A segunda migration restringe a execução da função SQL ao backend, incluindo a verificação das permissões no banco hospedado. Execute as duas na ordem do histórico.

A migration de presença cria somente a função SQL `list_indicator_project_presence`, executável pelo backend. Ela retorna os pares distintos de indicador e mês de projetos visíveis sob as políticas RLS existentes. Não há cópia desses vínculos no banco dos indicadores. A consulta usa uma autorização de cinco minutos, com audiência e permissão exclusivas para leitura de presença; essa autorização não permite criar projetos. Se a conta ainda não tiver identidade Sprint Art vinculada, o painel informa a necessidade de login em vez de afirmar que não existem projetos.

**Edge Function fora de migration:** `projects-integration`, no Sprint Art. O gateway JWT da plataforma fica desativado somente para essa Function, pois ela valida explicitamente a sessão normal ou a autorização específica assinada. Ela nunca aceita uma identidade informada sem validação.

## Configuração

Primeiro, vincule cada pasta ao banco correto. `supabase login` autentica a conta da CLI e pode ser executado em qualquer pasta. A conta precisa ter acesso administrativo aos dois projetos. No Git Bash:

```bash
cd ~/Documents/GitHub/odontoart-indica && supabase link --project-ref biallwebhahoglhlzsan
cd ~/Documents/GitHub/sprint-art && supabase link --project-ref jnpgelrbnjsiwmzzdqzh
```

Confira `supabase/.temp/project-ref` antes de executar migrations. Depois de aplicá-las, o script do painel configura apenas os campos necessários de autenticação:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/configure-sprintart.ps1 -Mode inspect
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/configure-sprintart.ps1 -Mode configure
```

O servidor OIDC do Sprint Art exige uma chave de assinatura ativa ES256 ou RS256. O script recusa configurar o provedor enquanto essa condição não for atendida. O modo abaixo registra o segredo legado no sistema de chaves do Supabase e prepara uma chave ES256 sem revogar a anterior:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/configure-sprintart.ps1 -Mode activate-oidc-signing -Project sprintart
```

A ativação ocorre somente depois que a chave aparece no JWKS público. Se o cache ainda retornar a lista anterior, o script encerra com erro explícito e mantém a nova chave em standby. Confirme a propagação e execute novamente; a chave preparada será reutilizada. A chave HS256 anterior permanece `previously_used` após a ativação, mantendo válidas as sessões e chaves API antigas. Não revogue essa chave como parte desta integração.

Essa assinatura do Auth é independente da autorização de projetos assinada pelo servidor do painel, que continua usando HS256 com seu próprio segredo. A rotação do Auth não altera `SPRINTART_INTEGRATION_SECRET`.

Antes da ativação, as Functions chamadas pelo navegador precisam validar a sessão no próprio handler. `sprint-follow`, `sprint-unfollow`, `sprint-interna-follow` e `sprint-interna-unfollow` já usam `auth.getUser(token)` antes de acessar dados; seu gateway legado foi desativado em `supabase/config.toml`. Publique essas quatro Functions antes de ativar ES256. As Functions de serviços, notificações e endpoints antigos que não são chamados com sessão pelas aplicações atuais mantêm seu gateway e continuam usando as chaves API legadas. Uma nova Function com validação no gateway exige revisão antes da ativação.

Referências: [assinaturas OIDC](https://supabase.com/docs/guides/auth/oauth-server/oauth-flows) e [rotação de chaves com preservação das sessões](https://supabase.com/docs/guides/auth/signing-keys).

O script reutiliza a credencial do perfil padrão da CLI no Windows ou `SUPABASE_ACCESS_TOKEN` definido no processo. Não imprime credenciais. Em outros sistemas, use `node scripts/configure-sprintart.mjs --configure` com essa variável definida de forma segura. O estado de configuração e os segredos ficam em `output/sprintart-integration.local` e `output/sprintart-secrets.local`, ignorados pelo Git. Proteja esses arquivos; eles permitem retomar uma configuração interrompida sem duplicar clientes nem gerar outro segredo. Se o Auth ainda estiver reiniciando após a ativação do OAuth, o script mostra a falha; execute novamente após confirmar a disponibilidade. Não há repetição automática.

O script recusa substituir outro hook de cadastro, outro cliente ou outra tela OAuth. A API de clientes OAuth omite o campo opcional `clients` quando não há registros; o script reconhece e informa essa representação vazia prevista pelo contrato.

Variáveis do **servidor do painel**: `SPRINTART_URL`, `SPRINTART_SUPABASE_URL`, `SPRINTART_INTEGRATION_SECRET`. Nunca use prefixo `VITE_` para o segredo.

Variável pública do **frontend Sprint Art**: `VITE_INDICADORES_ALLOWED_ORIGINS`, com origens exatas separadas por vírgula. Inclua `https://rmr.odontoart.com` e `https://indica-odonto.vercel.app`.

Segredos da **Function Sprint Art**: `SPRINTART_INTEGRATION_SECRET` igual ao servidor do painel e `PROJECTS_ALLOWED_ORIGINS` com as origens exatas dos dois sistemas. `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` são fornecidos pela plataforma. A chave administrativa nunca vai ao frontend.

```powershell
# Executar na pasta sprint-art:
supabase secrets set --project-ref jnpgelrbnjsiwmzzdqzh --env-file ../odontoart-indica/output/sprintart-secrets.local
supabase functions deploy projects-integration --project-ref jnpgelrbnjsiwmzzdqzh --use-api
```

O OAuth usa a tela `https://sprintart.odontoart.com/oauth/consent` e o callback `https://biallwebhahoglhlzsan.supabase.co/auth/v1/callback`. O painel termina o login em `/auth-callback`. A tela de consentimento precisa estar publicada no domínio configurado para concluir o login real.

## Execução e publicação

No desenvolvimento, configure `.env.local` do painel com o segredo, `SPRINTART_URL=http://localhost:5173`, `SPRINTART_SUPABASE_URL`, `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` do painel; `npm run dev -- --port 8080` carrega as variáveis privadas no processo Node. Os dois últimos valores são a mesma URL e chave pública configuradas no frontend do painel, com os nomes exigidos pelo middleware do servidor. Reinicie esse processo depois de alterar o arquivo. Execute o Sprint Art na porta 5173 e autorize `http://localhost:8080`. A configuração OAuth remota continua usando a tela de consentimento do domínio público e retorna ao callback local autorizado.

Publique o frontend do Sprint Art antes do painel. As rotas `/oauth/consent` e `/integracoes/indicadores` precisam estar disponíveis. O build do painel deve usar as variáveis de servidor da hospedagem. Os arquivos locais de ambiente e os segredos não devem ser enviados em commits nem em arquivos de upload de deployment.

O Sprint Art usa `base: '/'` no Vite. Assim, os arquivos JavaScript e CSS continuam em `/assets/` quando a página é aberta por uma rota com mais de um segmento. As regras de `vercel.json` entregam `index.html` somente nas rotas da aplicação. Arquivos ausentes devem retornar 404; não devem receber HTML com status 200. Ao adicionar uma rota, atualize também a regra de hospedagem correspondente.

## Diagnóstico do login

Para consultar os últimos 20 erros de autenticação na última hora, sem alterar a configuração:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/configure-sprintart.ps1 -Mode auth-errors -Project indicators
```

Use `-Project sprintart` para o provedor ou `-Project all` para ambos. A consulta retorna horário, status, código, mensagem e caminho do erro. Ela não consulta tokens de sessão.

O código `refresh_token_not_found` indica que a sessão salva não pode mais ser renovada. O usuário deve iniciar um novo login. Esse erro é independente de arquivos JavaScript recebidos como HTML: estes impedem o carregamento da tela de consentimento antes de concluir a autenticação.

Para verificar a autenticação entre servidores e a publicação da chave ativa:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/configure-sprintart.ps1 -Mode verify-oidc -Project sprintart
```

Esse modo usa um código sintético inexistente (`diagnostic-nonexistent-code`) e exige a resposta `invalid_grant`. Isso comprova que o cliente foi autenticado antes de o código inválido ser recusado. O erro intencional aparecerá nos logs do Auth. A verificação não cria usuário, sessão ou projeto, não envia e-mail e não substitui um login real. O modo `inspect` também mostra apenas os metadados das chaves, sem seus valores secretos.

## Validação

Os testes cobrem a assinatura da identidade, rejeição de mensagens de outra origem, cálculos com dados pendentes, transação, RLS, múltiplos projetos, repetição de solicitação, falhas de catálogo, preservação do formulário e abertura sem recalcular a grade. Execute `npm test` e `npm run build` nos dois repositórios. No Sprint Art, valide também `deno check --config supabase/functions/projects-integration/deno.json supabase/functions/projects-integration/index.ts`.

Após publicar, valide com um usuário cadastrado nos dois sistemas: entrar pelo Sprint Art, abrir o **+**, salvar dois projetos para o mesmo indicador/mês, permanecer no painel e abrir um link. Confira o registro histórico no detalhe do projeto. A validação automática não substitui esse teste com uma sessão real.

## Entrega em 14/12/2026

As três migrations e a Edge Function foram aplicadas nos projetos indicados. O provedor OIDC, o hook de cadastro, as origens autorizadas e as variáveis de servidor foram configurados. Foram validados 133 testes do painel e 12 do Sprint Art, os dois builds e a tipagem da Function. A tipagem do painel passou. A verificação completa de tipos do Sprint Art ainda aponta 70 erros já presentes no código anterior: a comparação isolada com o commit original e o SDK antigo apontou 71 erros, sem novos erros introduzidos pela integração.

As verificações remotas confirmaram a rejeição de sessão ausente, origem não autorizada e autorização adulterada; também confirmaram os redirecionamentos do OIDC até a tela de consentimento. Nenhum projeto real foi criado para esses testes. O segredo não foi encontrado nos artefatos públicos dos dois builds.

Prévias iniciais publicadas e com build aprovado (anteriores à correção dos caminhos dos arquivos abaixo):

- Painel: https://indica-odonto-robwaukof-odontoart-tech.vercel.app
- Sprint Art: https://sprint-4a9ihacc9-odontoart-tech.vercel.app

Com autorização do usuário, os frontends foram publicados em produção, primeiro o Sprint Art e depois o painel. A Vercel confirmou estado `READY` e os domínios oficiais:

- Sprint Art: https://sprintart.odontoart.com — publicação inicial `dpl_7eFaw2RtEUqJobmqjnVJYi5g6FBA`, substituída pela correção abaixo.
- Painel: https://rmr.odontoart.com — `dpl_8cUa4D9Pv1GiK3rMCyj9aAt4Ur3h`.

Os servidores locais foram iniciados em http://localhost:5173 e http://localhost:8080. O login local usa a tela de consentimento oficial e retorna ao painel local. O fluxo completo de criação ainda precisa ser conferido com uma sessão real de usuário; os testes automáticos e as verificações remotas não substituem essa validação. Não houve commit nem push nos repositórios.

### Correção do carregamento do login em 14/12/2026

O build do Sprint Art gerava referências `./assets/`. Em `/oauth/consent`, elas eram resolvidas como `/oauth/assets/`; a regra genérica da hospedagem respondia com o HTML da aplicação. Isso causava os erros de MIME informados e afetava o login iniciado tanto no painel local quanto em produção, pois ambos usam o consentimento público.

A correção de `vite.config.ts` e `vercel.json` foi publicada em https://sprintart.odontoart.com, deployment `dpl_8BciTtRhCbG5xqyvt1dMM4qq3ykV`, confirmado como `READY`. O build passou. Os caminhos do HTML gerado foram conferidos em `/oauth/consent`, `/integracoes/indicadores` e `/projetos`. Nas duas primeiras rotas públicas, o HTML publicado agora aponta para `/assets/`; os seis arquivos JavaScript retornaram 200 com `application/javascript`, e o CSS retornou 200 com `text/css`. O caminho incorreto `/oauth/assets/router-Cb1848VC.js` retornou 404. O servidor local reiniciou após a mudança do Vite.

Os logs do Auth do painel confirmaram `refresh_token_not_found` para a sessão anterior. É necessário iniciar um novo login para obter uma sessão válida. A verificação visual ficou bloqueada pela indisponibilidade da integração de navegador do Codex; o login completo com uma sessão real não foi validado nesta correção. Não houve migration nem alteração da Edge Function.

### Diagnóstico da troca do código OIDC em 14/12/2026

Após a correção dos arquivos, o login chegou à troca do código, mas falhou com `Unable to exchange external code`. O primeiro erro registrado no Sprint Art foi `HS256 is not supported for ID token signing`. A biblioteca OAuth usada pelo Auth tentou depois outro método de autenticação; por isso, a mensagem final relatava `client_secret_post` incompatível com o cliente registrado como `client_secret_basic`. A causa inicial era a assinatura HS256. O cliente continua usando `client_secret_basic`, confirmado por uma requisição de diagnóstico autenticada. O [código do provedor Supabase](https://github.com/supabase/auth/blob/master/internal/api/provider/custom_oauth.go) delega a troca à biblioteca OAuth; a [implementação dessa biblioteca](https://github.com/golang/oauth2/blob/master/oauth2.go) documenta a detecção automática do método.

As quatro Functions de seguir/deixar de seguir foram comparadas com o código publicado antes do ajuste. Seu código permaneceu igual; somente a configuração do gateway foi alterada e publicada. Dois testes locais e oito verificações remotas confirmaram que todas recusam sessão ausente ou inválida com 401 antes de acessar dados ou enviar e-mail. Os sete testes de preparação das chaves confirmaram a preservação da chave anterior, a interrupção antes de publicar o JWKS e a recusa de estados incompatíveis. Execute `node --test scripts/sprintart-oidc.test.mjs` para esses testes administrativos.

A ativação foi concluída após expirar o cache público do JWKS. A chave ES256 `66a467f6-9ca2-4732-9700-fcfc5b89db6a` ficou `in_use`; a chave HS256 `c638aae0-2f2a-4365-be67-499f9036f799` ficou `previously_used`, sem revogação. O provedor `custom:sprintart` foi reconfigurado e o modo `verify-oidc` passou, confirmando a autenticação Basic e a chave ativa no JWKS. A atualização do provedor no script passou a usar seu `identifier`, como exige a API, em vez do UUID interno. Os ajustes valem para produção e localhost, pois ambos usam esse Auth remoto.

Não houve migration de banco nem mudança de regras de cadastro. Houve alteração de configuração e publicação das Functions `sprint-follow`, `sprint-unfollow`, `sprint-interna-follow` e `sprint-interna-unfollow`. A Function `projects-integration` não foi alterada nesta correção. O teste técnico não realizou login com uma conta real: inicie uma nova tentativa em **Voltar ao login → Entrar com Sprint Art**, pois o código do erro anterior não pode ser reutilizado.

### Destaque de notas e projetos em 14/12/2026

A migration `20261214040000_indicator_project_presence.sql` foi aplicada no Sprint Art, e a Edge Function `projects-integration` foi atualizada com a ação de consulta de presença. O painel foi publicado em https://rmr.odontoart.com, deployment `dpl_6etEL5kX4m8XVoDxGZgirFyELKdr`, com estado `READY`. Os ícones usam laranja forte nos temas claro e escuro, com traço mais espesso quando há conteúdo.

Passaram 41 testes direcionados do painel e 11 do Sprint Art, incluindo consulta paginada de notas, retirada do destaque após remoção, falha de atualização sem manter informação obsoleta, autorização restrita, RLS e remoção do último projeto. A tipagem do painel, a tipagem da Function e o build passaram. O CSS publicado contém as cores de destaque. A Function publicada recusou uma autorização válida referente a uma conta inexistente; nenhum projeto real foi criado para validação.

### Tamanho do formulário e prazo de entrega em 14/12/2026

A janela de projetos usa 96% da altura e da largura disponíveis, com largura máxima de 1600 px. O formulário incorporado ocupa a área restante, sem o limite interno de 672 px nem uma segunda rolagem de página. Os campos usam duas colunas em telas a partir de 768 px; o cabeçalho e os botões de criar/cancelar permanecem fora da área de rolagem dos campos.

Na criação de projetos, o prazo tem máscara `dd/mm/aaaa`. O calendário usa React DayPicker em um diálogo HTML, pois `HTMLInputElement.showPicker()` lança `SecurityError` em iframe de outra origem ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/HTMLInputElement/showPicker)). Digitar, escolher ou limpar uma data altera somente o formulário. O envio continua ocorrendo em **Criar Projeto**, com uma data ISO sem conversão de fuso; datas inexistentes ou incompletas impedem a gravação e mostram o valor inválido.

Passaram 9 testes do formulário e 18 testes do painel, além dos dois builds. A verificação de tipos do Sprint Art continua com os mesmos 70 erros anteriores, sem erros nos arquivos desta correção. O teste visual no navegador permaneceu bloqueado pela conexão do navegador do Codex. Não houve migration nem criação/alteração de Edge Functions.

Correção publicada em produção: Sprint Art `dpl_5t5HBbtc4FxgCBRXEu2btyAiD4ts` e painel `dpl_CYqd2yB7aTB5AbVeRAGjQhjfYrwM`, ambos `READY` nos domínios oficiais. Os arquivos JavaScript/CSS publicados retornaram 200 com seus tipos corretos. O JavaScript do Sprint Art contém a máscara e o diálogo do calendário; o CSS do painel contém as novas dimensões da janela.

### Carregamento de notas e projetos em 15/12/2026

As duas janelas usam o diálogo nativo do navegador, que controla foco e bloqueia a interação com a grade ao fundo. Isso remove a varredura da grade feita pelo diálogo anterior e a animação de abertura/fechamento. A janela aparece durante a consulta; fechar notas cancela a leitura pendente. Cada abertura continua consultando os dados atuais. Falhas mostram a causa e impedem a edição de uma nota antiga; salvar continua exigindo **OK** e a conferência de alteração concorrente.

O middleware consulta o Auth uma vez por solicitação e entrega a identidade confirmada às funções do servidor. O formulário incorporado do Sprint Art tem uma entrada própria: não carrega os demais módulos nem inicializa outra sessão do Supabase no navegador. A ação `context` da Edge Function `projects-integration` retorna a origem validada e o catálogo atual de responsáveis/departamentos na mesma chamada, sob o mesmo usuário e RLS. Nenhum resultado de negócio é reaproveitado como cache. O cálculo do indicador continua usando dados atuais do servidor.

Publicar primeiro a Function, depois o frontend Sprint Art e por último o painel. A resposta ampliada da Function aceita o frontend anterior, mas o novo frontend exige o catálogo na resposta. Não há migration nova. A única Edge Function alterada nesta correção é `projects-integration`.

No ensaio local em jsdom com 300 indicadores e 12 meses, o processamento da abertura de notas passou de 374 ms para 33 ms; projetos, de 280 ms para 13 ms. Esses números não medem rede nem o navegador em produção. Os arquivos JavaScript/CSS iniciais do formulário incorporado passaram de 1.983.390 para 379.835 bytes antes de compressão, redução de 81%. A análise das dependências confirmou que os demais módulos, o roteador e o SDK de sessão não são importados pela entrada incorporada.

Passaram 47 testes direcionados do painel e 19 do Sprint Art, incluindo consulta lenta, cancelamento, salvamento, autenticação, rejeição de conta suspensa, erro do catálogo e preservação de rascunho durante atualização. Os dois builds, os tipos do painel e os tipos da Function passaram. O frontend Sprint Art mantém os mesmos 70 erros de tipagem anteriores, sem novos erros. Os testes da Function ficam junto dela, fora da compilação de tipos do frontend. A conexão de navegador do Codex permaneceu indisponível; o teste visual com uma sessão real continua pendente.

Publicação concluída, na ordem Function → Sprint Art → painel. Deployments `dpl_GHBQ8jEc7RJ4DhcwB5DntvRzN7vF` e `dpl_C4AfEgMvxzCmnb6J5WrE3zqteSJ1`, respectivamente, confirmados como `READY` nos domínios oficiais. A conferência remota encontrou a entrada incorporada separada, o diálogo nativo e o cancelamento da consulta nos arquivos publicados, todos com status 200 e tipo correto. A Function recusou sessão ausente (401) e origem não autorizada (403), ambas com referência de diagnóstico e `Cache-Control: no-store`. Nenhum registro real foi gravado para essa verificação.
