# Workflow de desenvolvimento

Execute na raiz com `npm run agent -- "Descrição da demanda"`. Verifique a tipagem com `npm run agent:check`. Use `codex login status` para conferir a autenticação e `codex login` caso a autenticação interativa seja necessária. No Windows, o orquestrador procura `codex.exe` no PATH e depois na extensão oficial do VS Code na pasta padrão do perfil. Use `CODEX_EXECUTABLE` para indicar diretamente o executável nativo.

O arquivo `agents/orchestrator/orchestrator.ts` define a sequência. Cada etapa abre uma sessão independente do Codex CLI e recebe a demanda original e os resultados anteriores aplicáveis. Os agentes seguem as regras do `AGENTS.md` da raiz e executam somente seu próprio papel.

1. [Requirements Analyst](requirements-analyst.md) analisa escopo, regras, impactos e critérios de aceitação em modo de leitura. Se houver perguntas, o orquestrador coleta as respostas no terminal e abre uma nova sessão de análise com a demanda original e todo o histórico. O Developer começa somente quando o Analyst retorna `READY`. Ctrl+C, fim da entrada ou ausência de terminal interativo interrompem o fluxo.
2. [Full Stack Developer](fullstack-developer.md) implementa a demanda no workspace e relata arquivos, decisões, testes e impedimentos. Uma implementação incompleta interrompe o fluxo.
3. [Quality Assurance](qa.md) revisa as alterações e executa testes, lint e builds aplicáveis com permissão de escrita no workspace para os artefatos dessas verificações. O QA registra defeitos sem corrigir o código.

A aprovação explícita do QA conclui a execução com código zero. Reprovação, bloqueio, saída inválida ou falha de uma etapa encerram a execução com código diferente de zero. Uma nova rodada requer outra execução.
