# Compras · SLC Sementes

App de requisições de compra da área: quem precisa pede, o comprador junta os pedidos em RCs no SAP,
Suprimentos emite o pedido e todo mundo acompanha até a entrega.

Roda no **GitHub Pages**, sem servidor e sem banco de dados externo (nada de Supabase, Firebase etc.).
O próprio GitHub guarda os dados, **criptografados**.

## Como funciona

| Peça | Onde fica | O que tem |
|---|---|---|
| Página (`index.html`) | este repositório, publicado no GitHub Pages | o app inteiro, criptografado. Sem senha, só aparece a tela de entrada. |
| Dados | ramo `dados` de um **segundo repositório** (o de dados) | solicitações, cadastros e anexos, cada arquivo comprimido e criptografado (AES-256-GCM). |
| Acessos | `chaves.json` no repositório de dados | para cada pessoa, a chave do app "embrulhada" com a senha dela (PBKDF2-SHA256, 600 mil iterações). O e-mail aparece só como hash com sal. Ninguém guarda senhas. |

- Ao entrar, o navegador usa e-mail e senha para abrir a chave, decifra o app e os dados.
- Quando alguém grava algo, o app manda o arquivo cifrado para o repositório de dados pela API do GitHub.
- As outras pessoas recebem a mudança em até 20 segundos, sem recarregar.
- Se duas pessoas gravam ao mesmo tempo, o GitHub recusa a segunda, e o app relê e reaplica a mudança. Nada se perde.
- O token de gravação no GitHub vai **dentro** da página criptografada. Ele só dá acesso ao repositório de dados.

## O que é preciso saber (segurança)

- **Tudo que está no GitHub é texto cifrado.** Sem a senha de alguém com acesso, não dá para ler nada.
- **Cada arquivo cifrado fica amarrado ao seu caminho.** Trocar um arquivo de lugar ou de nome no repositório faz a leitura falhar, em vez de mostrar dado errado.
- **A página bloqueia código de fora.** Uma política de segurança (CSP) só deixa rodar o próprio app e só conversa com o repositório de dados, não com o resto do GitHub. A página também não abre dentro de uma moldura de outro site. Links gravados nas solicitações só abrem se forem `http(s)`.
- **A sessão expira.** Depois de 30 minutos sem uso, o app sai sozinho. Se o administrador tirar o acesso de alguém, a pessoa é desconectada na próxima sincronização.
- **Quem entra consegue tecnicamente ler tudo.** A regra "o solicitante só vê as próprias" é da tela, não da criptografia. Um usuário com conhecimento técnico consegue extrair a chave e o token. Dê acesso só a quem é da área.
- **Senhas fracas podem ser quebradas fora do ar.** Como o `chaves.json` é público, uma senha curta pode ser adivinhada por tentativa. O app exige pelo menos 12 caracteres, sem o próprio e-mail e sem palavras comuns repetidas.
- **Tirar o acesso de alguém** impede o login, mas a pessoa pode ter guardado a chave, e as versões antigas de `chaves.json` continuam no histórico público. Se sair alguém que não é de confiança, ou se uma senha vazar, **troque a chave mestra** (veja "Trocar a chave mestra").
- **A página não leva cópia das senhas embrulhadas.** Elas são lidas na hora, então senha trocada e acesso retirado valem já no próximo login.
- **Os commits do repositório de dados não dizem nada.** O texto é sempre "Atualiza dados" e o autor é "App Compras": número de RC, de pedido, pessoa e e-mail do dono do token não aparecem. O que continua visível é a hora de cada gravação e o tamanho dos arquivos.
- **A regra é conferida de novo na hora de gravar**, sobre a versão mais nova. Se alguém criou a RC enquanto a tela estava aberta, a gravação é recusada e a tela se atualiza.

- **Cada ação confere o perfil.** Além de a tela esconder o que cada perfil não pode fazer, a própria ação (lançar pedido, mudar perfil, dar acesso, cancelar, receber, avaliar…) recusa quem não tem permissão, mesmo chamada pelo console ou por formulário montado à mão.
- **Dados fora do formato são ignorados na tela.** Quem tem o token poderia gravar dados forjados direto no GitHub (um id com HTML, uma quantidade negativa, um perfil inventado). O app descarta ou neutraliza esses valores antes de mostrar.
- **Limites de bom senso:** quantidade maior que zero e até 1 milhão, preço e valor de pedido positivos e dentro de um teto; linhas de devolução ou estorno no relatório do SAP não entram na conta.
- **Só entram anexos de tipos conhecidos:** PDF, imagem, .docx, .xlsx, .pptx, .odt, .ods, .csv, .txt, .rtf, e-mail (.msg, .eml) e desenho (.dwg, .dxf). Formatos antigos do Office (.doc, .xls), que podem ter macro, e compactados (.zip) ficam de fora.
- **A exportação para Excel e a cópia para o SAP não levam fórmulas.** Texto que começa com `=`, `+`, `-` ou `@` é neutralizado, e tabulações dentro de um campo não empurram as colunas.
- **Trocar a senha pede a senha atual**, para que uma tela deixada aberta não vire acesso permanente.
- **Use uma conta do GitHub só para o app, se puder.** Todas as páginas de uma mesma conta (`conta.github.io/...`) dividem a mesma origem no navegador, e uma delas comprometida alcança as outras.

### Auditoria

O ramo de dados não pode ser reescrito (a regra do repositório bloqueia force push e exclusão), então toda mudança fica registrada e pode ser desfeita. Para ver o que mudou fora do comum, rode de vez em quando (não precisa de token):

```powershell
python -E -P ferramentas\compras.py auditoria --repo DONO/app-compras-dados --desde 2026-12-01
```

O relatório lista pessoas novas, mudanças de perfil, acessos criados ou removidos, senhas trocadas, solicitações apagadas, histórico apagado e campos importantes (quantidade, preço, pedido, valor, nota…) alterados sem registro no histórico da solicitação, que é o sinal de edição feita com o token fora do app. Também aponta arquivo que voltou a uma versão antiga e acesso que abre a chave sem ser de uma pessoa ativa. Ele fica em `.local/auditoria/`.

## Primeira publicação

Pré-requisitos: Python 3.11+ com `pip install cryptography`, e Git.

1. **Crie dois repositórios públicos** no GitHub:
   - o do site (este);
   - o de dados, por exemplo `app-compras-dados`. Marque **Add a README**, porque ele não pode nascer vazio.
2. **Proteja o repositório de dados.** Em *Settings → Rules → Rulesets → New branch ruleset*:
   - Target: *All branches*.
   - Marque **Restrict creations**, **Restrict deletions** e **Block force pushes**. No Restrict creations, crie antes o ramo `dados` (o primeiro envio faz isso) e só então marque.
   - Não coloque ninguém em *Bypass list*.

   Assim, nem o token consegue apagar o histórico.
3. **Crie o token.** Em *Settings (do seu perfil) → Developer settings → Fine-grained tokens → Generate new token*:
   - Repository access: *Only select repositories*, só o repositório de **dados**.
   - Permissions → Repository permissions → **Contents: Read and write**. Nada mais.
   - Validade: a maior que a empresa permitir. Anote a data para trocar antes de vencer.
4. **Jeito rápido, com dados fictícios:** o script abaixo gera a base fictícia com você como administrador, pede o token sem mostrá-lo, envia os dados, constrói, confere e publica a página. Ele substitui os passos 4 a 6.
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\ferramentas\publicar.ps1 -RepoDados DONO/app-compras-dados -RepoSite DONO/app-compras-slc-sementes -AdminEmail SEU.EMAIL@empresa -AdminNome "Seu Nome"
   ```
   Para republicar só a página depois de mudar o código, troque `-AdminEmail …` por `-SoPagina`.

   **Com os dados reais:** gere os dados a partir do histórico. Num terminal PowerShell, na pasta deste repositório:
   ```powershell
   python ferramentas\compras.py migrar --db ..\controle-rc\instance\controle_rc.db --admin-email SEU.EMAIL@empresa --admin-nome "Seu Nome"
   ```
   O comando mostra a sua **senha provisória** uma única vez. No primeiro acesso você cria a sua.
5. **Envie os dados e publique a página.** O script pede o token sem mostrá-lo. Não escreva o token direto num comando: o PowerShell guarda os comandos digitados num arquivo de histórico.
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\ferramentas\publicar.ps1 -RepoDados DONO/app-compras-dados -RepoSite DONO/app-compras-slc-sementes
   ```
6. **Ative o site.** em *Settings → Pages* do repositório do site, escolha *Deploy from a branch*, `main`, pasta `/ (root)`.
7. Entre no endereço do Pages com o seu e-mail e a senha provisória. Em **Pessoas e acessos**, dê acesso aos outros.

## Logins pelo terminal

Para criar o login de alguém, ou gerar senha nova para quem esqueceu (inclusive você):
```powershell
powershell -ExecutionPolicy Bypass -File .\ferramentas\acesso.ps1 -RepoDados DONO/app-compras-dados -Email pessoa@empresa -Nome "Nome da Pessoa" -Papel admin
```
- `-Papel`: `admin` (vê tudo), `suprimentos` (comprador), `gestor` (só consulta: gerencial, painel, pendências e histórico) ou `solicitante`. Depois dá para mudar em **Pessoas e acessos**.
- Para corrigir o e-mail de alguém sem perder o histórico, use `-Email antigo@empresa -NovoEmail certo@empresa`. O login antigo deixa de valer.
- O script mostra a senha provisória numa linha sozinha. Copie só os caracteres; a pessoa troca no primeiro acesso.

## Ver o app como comprador ou solicitante

Quem é administrador tem, no menu do usuário (a bolinha com as iniciais), a opção **Ver o app como**: Administrador, Comprador, Gestor ou Solicitante.
Só muda a tela: o que for feito continua registrado no nome de quem está logado. Uma faixa amarela avisa quando o modo está ligado.

## Planilhas

**Solicitante: vários itens de uma vez.** Em *Nova solicitação*, use **Importar itens de uma planilha** (.xlsx ou .csv). **Baixar o modelo** traz as colunas: grupo de material, item, quantidade, unidade, conteúdo da embalagem, preço estimado, especificação, marca, código SAP e link. Cada linha vira um item do formulário; ao enviar, cada item vira uma solicitação. Até 100 itens por vez. **Cada planilha leva um grupo de material só**: o grupo vem do código SAP ou, sem código, da coluna “Grupo de material”. Se houver mistura, a planilha inteira é recusada e o app mostra em que linhas está cada grupo. Unidades que o app não conhece, quantidades vazias e links inválidos aparecem como aviso para corrigir antes de enviar.

**Comprador: relatório de pedidos do SAP.** Em *Compras*, use **Importar pedidos do SAP** com a lista de pedidos exportada do SAP (ME2N) em .xlsx. O app:
- liga cada linha à solicitação pelo número da RC e do item da RC;
- lança o número do pedido, a data, o fornecedor e o valor do pedido (quantidade × preço líquido ÷ unidade de preço);
- ignora linhas eliminadas no SAP e linhas sem RC; divisões de remessa do mesmo item não são somadas duas vezes;
- mostra tudo numa tela de conferência antes de gravar.

O valor do pedido aparece no detalhe da solicitação ao lado do valor estimado, com a diferença, e o **Painel** mostra o total estimado nas RCs, o total dos pedidos e os maiores aumentos e economias. Pedidos em outra moeda ficam fora da comparação. O valor também pode ser lançado à mão no formulário do pedido.

**Excel.** Em *Compras*, cada etapa tem um botão que baixa as linhas da tela em .xlsx, com os filtros escolhidos: o que falta abrir RC, o que falta comprar, o que falta chegar. *Pendências por pessoa*, *Gerencial* e *Histórico* também.

O relatório é lido no navegador: ele não é enviado a lugar nenhum, só o resultado vai para os dados cifrados.

## Regras do fluxo

- **Prazo mínimo por prioridade**, em dias corridos: Baixa 60, Média 30, Alta 10 (mudam em *Cadastros*). O calendário não aceita data antes disso. Só o comprador libera, com justificativa, que fica no histórico.
- **Coordenador que solicitou** é obrigatório, escolhido da lista de *Cadastros*. Não é uma aprovação.
- **Devolvida**, o prazo do comprador para. Quando o solicitante reenvia, recomeça do zero. Se o próprio comprador encerra a devolução, só os dias parados são descontados.
- **Entregue/faturado** é marcado pelo comprador. Só então o solicitante confirma o recebimento; ele vê o aviso ao abrir o app. O app não tem servidor, então não manda e-mail sozinho: o botão **Avisar por e-mail** abre a mensagem pronta no e-mail do comprador. Se o solicitante diz que não chegou, veio faltando ou com defeito, a compra volta para o comprador.
- **Já foi comprado?** Para o solicitante, ter RC aparece como “Ainda não comprado”. “Comprado” só depois do pedido emitido.

## Conta contábil, centro de custo e cópia para o SAP

- O **código SAP** diz a conta e o grupo (*Cadastros → Materiais*). A **fazenda e o departamento** dizem o centro de custo (*Cadastros → Centros de custo*). O comprador pode trocar os dois na solicitação; só a troca é gravada, o resto acompanha o cadastro.
- As bases de materiais, contas, centros de custo e coordenadores entram por planilha, com modelo para baixar. Quem já existe é atualizado; ninguém é apagado.
- As **colunas da cópia para o SAP** são escolhidas em *Cadastros → Cópia para o SAP*, na ordem da tela da ME51N.
- Enquanto os dados reais não chegam, `python -E -P ferramentas/compras.py cadastros-demo --repo DONO/app-compras-dados` enche esses cadastros com dados fictícios. Ele não troca nada que já esteja preenchido.

## Painéis

- **Meu painel** (solicitante): quantas abriu, em andamento, ainda não compradas, a entregar e recebidas.
- **Pendências por pessoa** (comprador e gestor): o que falta de cada solicitante ou coordenador, em que etapa está.
- **Gerencial** (comprador e gestor): gasto por centro de custo, cultura, área e conta, do maior para o menor ou o contrário. O gasto é o valor dos pedidos emitidos, no mês da emissão; pedidos em outra moeda ficam de fora.
- **PDF**: em cada painel, só os indicadores ou o painel todo. O navegador abre a impressão; escolha “Salvar como PDF”.

## Painel

No topo, os **números do período**: solicitações, RCs criadas, pedidos (OC) emitidos e entregas; e os valores **solicitado** (preço estimado por quem pediu), **executado** (valor dos pedidos), a diferença entre os dois (só nos itens que têm os dois valores) e o valor já entregue. Abaixo: as etapas do pedido à entrega com quantidade e valor, o valor executado por mês, os fornecedores com mais valor e os itens em que o pedido mais se afastou do estimado. O filtro de período e de departamento vale para tudo.

Na base fictícia, os pedidos ganham um valor inventado perto do preço de catálogo. Numa base fictícia já publicada, rode uma vez `.\ferramentas\valores-demo.ps1 -RepoDados DONO/app-compras-dados` (só mexe nas solicitações criadas pela demonstração).

## Guarde a chave mestra

`.local/chave-mestra.txt` é a chave que cifra tudo. Ela **não** vai para o GitHub (está no `.gitignore`).
Guarde uma cópia num lugar seguro. Sem ela não dá para gerar uma página nova; os dados continuam abrindo pelas senhas das pessoas, mas a manutenção fica travada.

## Atualizar o app (mudanças no código)

Edite os arquivos em `fonte/` e rode:
```powershell
python ferramentas\compras.py construir --repo DONO/app-compras-dados
```
Depois faça commit e push do `index.html`. Se `COMPRAS_TOKEN` não estiver definido, o comando reaproveita o token que já está na página atual.

## Trocar o token

Quando o token vencer:
1. Gere um token novo (passo 3) e apague o antigo no GitHub.
2. Rode `.\ferramentas\publicar.ps1 -RepoDados … -RepoSite … -SoPagina`, que pede o token novo e publica a página.

## Trocar a chave mestra

Use quando sair alguém em quem não se confia mais, ou se a chave, uma senha ou o token vazar. Gere antes um token novo e apague o antigo.
```powershell
powershell -ExecutionPolicy Bypass -File .\ferramentas\trocar-chave.ps1 -RepoDados DONO/app-compras-dados -RepoSite DONO/app-compras-slc-sementes
```
Todos os arquivos são cifrados com uma chave nova numa gravação só, cada pessoa com acesso ganha uma senha provisória (mostrada uma vez) e a página é publicada de novo. As chaves anteriores ficam em `.local/chaves-antigas/`, porque a auditoria precisa delas para ler o histórico.

O que foi publicado antes continua legível para quem guardou a chave antiga. Se isso for um problema, comece com um repositório de dados novo e apague o antigo.

## Testar localmente, sem internet

Com dados **fictícios** (pessoas, fornecedores e códigos SAP inventados):

```powershell
$env:COMPRAS_SENHA_TESTE = "uma-senha-de-teste-longa"
python ferramentas\compras.py --pasta .local\teste demo
$env:COMPRAS_TOKEN = "teste-local"
python ferramentas\compras.py --pasta .local\teste construir --repo teste/compras --api http://localhost:5080/api --raw http://localhost:5080/raw --saida .local\teste\index.html
python ferramentas\compras.py --pasta .local\teste servidor
```
Abra http://localhost:5080. Estas contas usam a senha de teste:
- `admin@exemplo.com`
- `compras@exemplo.com`
- `solicitante@exemplo.com`

O servidor simula a API do GitHub e grava em `.local/teste/servidor/`.

Para conferir que nada ficou sem cifrar:
```powershell
python ferramentas\compras.py --pasta .local\teste conferir --pagina .local\teste\index.html
```

## O que veio da lista do SharePoint

A lista misturava muita coisa no campo de observações. No app, cada informação tem o seu lugar:

| Na lista | No app |
|---|---|
| "cobrar no centro X" nas observações | **Cobrar de outro centro de custo** (vai para a coluna *Centro de custo* da cópia para o SAP) |
| "SOLICITANTE: fulano" nas observações | **Para quem é?** |
| link colado nas observações | **Link de referência** do item |
| fornecedor ou orçamento nas observações | **Fornecedor sugerido ou orçamento** |

A migração (`migrar`) já separa esses campos das observações antigas.

Para facilitar o dia a dia:
- **Solicitante:**
  - departamento e centro vêm preenchidos com os do último pedido;
  - ao digitar o item, o app sugere o que já foi pedido e preenche unidade, embalagem, preço e código SAP;
  - "Pedir de novo" mostra os itens que a pessoa mais pede;
  - o cartão mostra RC, pedido e previsão de chegada;
  - o app só pede avaliação de entregas do último mês.
- **Comprador:**
  - cada linha mostra o último fornecedor e o último preço do item;
  - o detalhe lista as compras anteriores do mesmo item, pelo nome ou pelo código SAP;
  - a busca avisa quando há resultados no histórico.

## Estrutura

- `fonte/casca.html`: tela de entrada, a única parte não cifrada.
- `fonte/cripto.js`: criptografia no navegador (WebCrypto).
- `fonte/armazenamento.js`: o GitHub como banco de dados (leitura incremental, gravação com reaplicação em conflito).
- `fonte/regras.js`: status, prazos, urgência e permissões.
- `fonte/app.js`: telas do solicitante, do comprador, painel, histórico e administração.
- `fonte/planilhas.js`: leitura de .xlsx e .csv e criação de .xlsx no navegador, sem bibliotecas.
- `fonte/importacoes.js`: importação de itens e do relatório de pedidos do SAP; estimado x pedido.
- `fonte/gestao.js`: conta e centro de custo, entregue/faturado, cópia para o SAP, Excel, PDF, painéis e bases de cadastro.
- `fonte/inicio.js`: inicia o app depois que todo o código foi carregado.
- `fonte/app.css`: identidade visual SLC Sementes, com tema claro e escuro.
- `ferramentas/compras.py`: migração, base fictícia, construção, envio, acessos, troca da chave, auditoria, conferência e servidor de teste.
- `ferramentas/demo.py`: gerador da base fictícia.
