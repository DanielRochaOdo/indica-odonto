- Ao concluir cada modificação, informe se houve migration e, em caso positivo, qual(is).
- Informe se houve criação ou alteração de Functions que não sejam provenientes de migration e identifique qual(is).
- Use a linguagem padrão ASD-TSE100 para se comunicar comigo.

## Protocolo de refatoração e implementação

- Preserve as regras de negócio existentes. Valide os resultados com testes de regressão ao alterar cálculos, importações e persistência.
- Não introduza fallbacks, supressão de erros, valores padrão silenciosos, dados obsoletos ou outras tratativas que escondam a causa real de uma falha ou possam criar inconsistências e problemas futuros.
- Em caso de falha, preserve e exponha contexto suficiente para diagnóstico; registre erros de forma acionável e corrija a causa raiz. Só implemente recuperação automática quando ela for necessária ao requisito, segura, explícita, observável e documentada; ela nunca deve mascarar a falha.
- Toda refatoração e implementação deve seguir consistentemente SOLID, KISS, DRY e YAGNI. Prefira a solução mais simples que atenda aos requisitos, evite duplicação e abstrações desnecessárias e mantenha responsabilidades claras.
- Planilhas são formatos de importação e exportação. O domínio deve relacionar indicadores por identificadores estáveis e períodos de negócio, sem coordenadas de células ou fórmulas de Excel. Conversões do legado ficam restritas a migrations. Resultados calculados não são editáveis como lançamentos de origem. É permitido informar um valor manual que substitua explicitamente o cálculo de um mês: registre-o separadamente, identifique-o na interface, preserve a regra e permita voltar ao cálculo automático. Mensagens devem identificar os dados de origem pelo nome e pelo período.
