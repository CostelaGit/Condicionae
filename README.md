# Condicionae

> Organize a manutenção de ar-condicionado da sua empresa PJ em um só lugar.

O **Condicionae** é um sistema local para profissionais e pequenas empresas prestadoras de serviços de climatização. Reúne cadastros, escopos de manutenção, planejamento, registros de visitas e emissão de PDFs — para reduzir a dependência de planilhas e documentos separados.

**Idioma:** português brasileiro · **Uso:** aplicação web local · **Público:** prestadores PJ de manutenção de ar-condicionado

---

## O que você pode fazer

- Cadastrar a mantenedora, responsáveis técnicos, clientes e instalações.
- Guardar o logo opcional de cada cliente para identificar seus PDFs.
- Organizar equipamentos por instalação, tipo e TAG.
- Configurar tipos, periodicidades e ações de escopo pela interface.
- Planejar atividades e acompanhar os vencimentos.
- Abrir visitas como rascunho, registrar respostas, medições, observações e fotos.
- Emitir PDFs de PMOC e relatórios de manutenção.
- Ativar, desativar ou excluir cadastros quando permitido, preservando registros relacionados ao histórico.

> **Separação dos documentos:** o PMOC representa o plano previsto; o relatório registra o serviço executado. Uma atividade planejada não é marcada como concluída automaticamente.

## Pré-requisitos

- Node.js **22.18 ou superior**
- npm (incluído com o Node.js)

## Começar

No terminal, a partir da pasta do projeto:

```powershell
npm install
npm run dev
```

Abra [http://localhost:3000](http://localhost:3000). O banco local e as pastas de arquivos são criados automaticamente.

Para iniciar sem o modo de desenvolvimento:

```powershell
npm start
```

Para usar outra porta no PowerShell:

```powershell
$env:PORT = "3001"
npm start
```

## Fluxo inicial recomendado

1. Em **Mantenedora**, informe os dados da empresa prestadora e o responsável técnico.
2. Em **Clientes**, cadastre o cliente e, se quiser, envie o logo. Depois, crie uma ou mais instalações.
3. Em **Tipos e escopos**, revise os tipos e períodos disponíveis. Crie ou ajuste ações e frequências para a sua realidade.
4. Em **Equipamentos**, cadastre cada aparelho com TAG e instalação.
5. Em **Planos**, informe a instalação, a vigência e a data inicial para montar o calendário.
6. Em **Visitas**, abra um rascunho, selecione os equipamentos atendidos e preencha as ações aplicáveis.
7. Conclua a visita e, em **Documentos**, emita o PMOC ou o relatório correspondente.

Os intervalos são configuráveis em dias, semanas, meses ou anos. O cálculo mensal ajusta datas que não existem no mês de vencimento para o último dia daquele mês.

## Dados e arquivos

O Condicionae funciona localmente e guarda os dados na pasta do projeto:

| Caminho | Conteúdo |
| --- | --- |
| `data/` | Banco de dados SQLite |
| `uploads/` | Logos de clientes e fotos de visitas |
| `documents/` | PDFs emitidos |

Essas pastas são ignoradas pelo Git. **Não publique nem compartilhe esses dados:** podem conter informações pessoais, comerciais e imagens de clientes. Faça backups seguros antes de atualizar ou reinstalar o sistema.

## Desenvolvimento e testes

```powershell
npm run build
npm test
```

O build verifica os tipos TypeScript. Os testes cobrem cálculo de intervalos, persistência básica e geração básica de PDF.

## Arquitetura

- **Interface:** HTML, CSS e JavaScript, responsiva e em português brasileiro.
- **Servidor/API:** Node.js, TypeScript e Express.
- **Persistência local:** SQLite via SQL.js.
- **PDFs:** PDFKit.
- **Arquivos enviados:** Multer, com logos PNG, JPEG ou WebP de até 5 MB.

## Importante antes de usar em produção

Este projeto é um **MVP local**, não um serviço hospedado pronto para receber dados pela internet.

- Não há autenticação server-side nem controle de acesso efetivo. A tela de usuários serve para cadastro, mas não representa login nem protege os dados.
- Banco, PDFs e imagens ficam no disco local. Antes de disponibilizar em rede ou internet, implemente autenticação, autorização, armazenamento seguro, HTTPS, backups e política de retenção.
- Revise os escopos, procedimentos, medições e frequências com o responsável técnico. Os exemplos iniciais são apenas ponto de partida.
- O sistema organiza informações e documentos; não atesta conformidade legal de PMOC.
- Os campos de assinatura nos PDFs são espaços para confirmação visual, não assinatura eletrônica com validade jurídica garantida.
- O logo do cliente é incluído em PDFs novos quando cadastrado. Alterar o logo depois não modifica PDFs já emitidos.

## Publicação no GitHub

O projeto não inclui dados de clientes, banco local, fotos ou PDFs no controle de versão. Antes de publicar:

1. Revise as informações e configurações que deseja compartilhar.
2. Escolha e adicione uma licença se quiser permitir reutilização do código. Sem licença, o padrão é **todos os direitos reservados**.
3. Inicialize o repositório e confira os arquivos que serão publicados:

```powershell
git init
git add .
git status
```

Confirme que `data/`, `uploads/`, `documents/`, `node_modules/` e `dist/` não aparecem como arquivos staged. Depois, crie um repositório vazio no GitHub, configure o remote e faça o primeiro push seguindo as instruções do próprio GitHub.
