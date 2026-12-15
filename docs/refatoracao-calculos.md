# Apuração por indicadores

## Modelo de negócio

A aplicação usa os identificadores dos indicadores e períodos do calendário. Ela não interpreta endereços de células, não executa fórmulas de Excel e não usa a posição das linhas para relacionar registros.

- `indicator_measurements`: lançamentos observados, numéricos ou textuais, por indicador e mês.
- `indicator_rules`: relações de apuração mensal ou anual, com indicadores de origem, períodos e operações estruturadas.
- `indicator_rule_dependencies`: vínculos com integridade referencial. Uma origem em uso não pode ser excluída sem revisar a relação.
- `src/lib/compute.ts`: apura resultados a partir dos lançamentos e relações. Não acessa planilhas nem banco.
- `src/lib/indicator-rules.ts`: valida e descreve as relações pelos nomes dos indicadores.
- `src/lib/data.ts`: carrega somente os campos do domínio atual.
- `src/lib/excel.ts`: adapta arquivos de entrada e saída ao domínio.

Uma relação recorrente, por exemplo cancelamentos divididos pela base ativa do mesmo mês, passa a valer nos novos meses cadastrados. Não é preciso copiar uma expressão para cada mês. Mudanças nos valores de origem atualizam os resultados.

## Interface

Lançamentos de origem são editáveis. Resultados automáticos são identificados e ficam protegidos contra edição direta e importação de valores calculados. A opção “Como este indicador é apurado” mostra os indicadores e períodos usados.

“Configurar apuração” permite selecionar as origens pelos nomes, escolher a operação e definir uma vigência geral ou uma exceção mensal/anual. Relações circulares são rejeitadas antes de salvar. Uma falha preserva a configuração digitada e apresenta a causa. Definições por período têm prioridade explícita sobre a definição geral.

Uma origem removida do escopo é representada explicitamente por `unresolved/missing_origin`. A interface mostra “Revisar apuração”, identifica o indicador e o período e orienta a completar a origem em “Configurar apuração”. As operações e origens conhecidas permanecem disponíveis para correção. A configuração incompleta nunca produz número, não aceita edição direta do resultado e propaga o erro a resultados dependentes. Novas gravações de regras incompletas são rejeitadas tanto na aplicação quanto no banco.

Uma base ausente produz uma pendência que identifica o lançamento esperado pelo nome e pelo mês. Uma base igual a zero informa que não há proporção a apurar. Nenhum desses casos inventa um percentual. Dados inválidos e relações circulares apresentam causas distintas. Pendências são registradas como informação; falhas são registradas como erros.

Totais são identificados pelo ano de apuração. Filtros de meses não alteram a regra de um total anual.

## Regras preservadas

A conversão conserva operações, precedência, proporções, unidades, constantes, agregações e relações com outros períodos. A coluna de total do sistema anterior representava explicitamente 2026; a migration usa esse ano como contexto original para converter os vínculos anuais.

Períodos inteiramente vazios permanecem sem resultado. Nas operações que já admitiam preenchimento parcial, um operando vazio continua a contar como zero quando outro registro está preenchido. Agregações continuam a ignorar texto comum e ausência de dado, mas propagam falhas das origens.

Metas, tolerâncias, seleção da meta mais específica, percentuais e variação mensal mantêm as regras anteriores.

## Migration

Arquivo: `supabase/migrations/20261214000000_indicator_domain_rules.sql`.

1. Bloqueia alterações concorrentes nas tabelas de origem durante a conversão.
2. Converte as referências do escopo original para IDs de indicadores e períodos de negócio.
3. Cria uma relação recorrente somente quando as relações observadas para aquele indicador são iguais após a conversão.
4. Preserva relações diferentes como definições por período. Não escolhe silenciosamente a última relação. Um novo mês sem definição nesse caso exige configuração de apuração.
5. Preserva lançamentos diretos históricos como exceções manuais explícitas.
6. Copia somente lançamentos de origem. Valores armazenados junto de fórmulas não viram lançamentos.
7. Protege resultados calculados também no banco e impede a exclusão de origens em uso.
8. Mantém os dados antigos e as coordenadas para auditoria. A aplicação não os consulta. O perfil autenticado deixa de gravar na tabela antiga `cells`.

A conversão é transacional. Referências a identificadores inexistentes ou ambíguos, operações não suportadas e dados incompatíveis interrompem a migration com indicador, período e causa. Um marcador explícito de origem removida (`#REF!`) é convertido para o estado de erro `unresolved/missing_origin`, preservando a estrutura restante da relação. A migration emite um aviso com o nome do indicador; o erro continua visível e bloqueia a apuração até uma definição válida. O registro original permanece disponível para diagnóstico. Não há conversão parcial nem substituição por valores antigos.

A conversão de crescimento mensal no primeiro mês do histórico aceita a comparação com o mês anterior somente quando o calendário é consistente e todas as demais regras registradas para o mesmo indicador comprovam essa relação. A migration registra essa conversão e mantém a ausência do dado anterior como pendência. Ela não cria um lançamento ou um período fictício. Constantes percentuais do escopo são convertidas para a proporção numérica correspondente.

As funções de interpretação do legado existem apenas na sessão da migration (`pg_temp`). Elas não fazem parte da aplicação. As funções SQL permanentes criadas pela migration são:

- `valid_indicator_expression(jsonb)`: valida a estrutura das relações.
- `sync_indicator_rule_dependencies()`: mantém os vínculos e verifica conflitos com lançamentos.
- `guard_indicator_measurement()`: impede gravação direta de resultados calculados.

Nenhuma Edge Function é criada. Nenhuma SQL Function é alterada fora da migration.

## Aplicação e compatibilidade

Esta versão exige a migration antes da publicação do aplicativo. Não há caminho alternativo que volte a interpretar coordenadas.

No projeto Supabase correto, confira primeiro o histórico e as migrations pendentes:

```sh
supabase migration list --linked
supabase db push --linked --dry-run
```

Depois da conferência, aplique pelo fluxo normal de migrations do projeto e publique esta versão. Uma falha de conversão precisa ser diagnosticada na origem antes de repetir a migration. A aplicação não deve ser publicada contra o esquema anterior.

A migration notifica o PostgREST para atualizar o cache do esquema após a criação das tabelas. A aplicação publicada deve incluir o suporte ao estado explícito de origem removida.

Em 14/12/2026, o acesso ao projeto foi restabelecido e a aplicação remota foi tentada. A transação foi revertida integralmente ao encontrar uma referência anterior ao histórico cadastrado. A conversão desse caso foi ajustada e validada com a relação comprovada pelos demais meses.

A verificação atualizada com uma cópia dos 3.456 registros reais concluiu a conversão, preservando todos os registros antigos e os 2.522 lançamentos de origem. Duas definições anuais têm origem removida do escopo: “CRESCIMENTO MENSAL PERCENTUAL TOTAL” e “CANCELAMENTOS - % REAL”. Elas permanecem como configurações explicitamente incompletas. Seus totais exigem a definição dos indicadores e períodos de comparação, enquanto as relações mensais e os demais indicadores podem ser carregados normalmente.

A migration `20261214000000_indicator_domain_rules.sql` foi aplicada com sucesso ao projeto `biallwebhahoglhlzsan` em 14/12/2026. O histórico remoto confirma a aplicação. A conferência encontrou 2.522 lançamentos, 370 regras e 486 vínculos, sem diferenças entre os lançamentos migrados e suas origens. As três tabelas novas responderam HTTP 200 pela API após a atualização do cache do esquema. As duas regras anuais incompletas permanecem sinalizadas.

## Importação e testes

A planilha continua sendo um formato de troca de dados. O arquivo inteiro é validado antes de gravar. Só os indicadores de entrada são importados; resultados automáticos são recalculados a partir deles. Metadados de arquivo não são relacionamentos do domínio.

Execute `npm test`, `npx tsc --noEmit` e `npm run build`. A suíte inclui execução real da migration em PostgreSQL local (PGlite), comparação dos resultados convertidos, novo mês sem coordenadas, proteção de origens e resultados, controle de acesso, rollback integral e testes de interface e importação.
