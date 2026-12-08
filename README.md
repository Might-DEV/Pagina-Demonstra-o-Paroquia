# Paróquia São Paulo Apóstolo — Site

Site institucional da Paróquia São Paulo Apóstolo, desenvolvido com HTML, CSS e JavaScript puros, sem frameworks.

## Estrutura atual

```
MAICON PROJETO/
├── index.html          Página principal da paróquia
├── liturgia.html       Página independente da Liturgia diária
├── css/
│   └── style.css       Estilos compartilhados de todas as páginas
├── js/
│   ├── script.js       Comportamentos da página principal
│   └── liturgia.js     Calendário, leituras, API, cache e áudio da Liturgia
├── imgs/
│   ├── logo/
│   ├── banner/
│   ├── hero/
│   ├── noticias/
│   ├── galeria/
│   ├── equipe/
│   ├── comunidades/
│   ├── pastorais/
│   ├── sacramentos/
│   ├── santos/
│   └── pix/
├── videos/
│   ├── video-institucional.mp4
│   └── LEIA-ME.txt
└── README.md
```

## Páginas

### Página principal

O arquivo `index.html` contém as seções da paróquia: início, história, comunidades, sacramentos, pastorais, agenda, notícias, equipe e contato.

### Página de Liturgia

A página `liturgia.html` é separada da página principal. Ela utiliza o `js/liturgia.js` exclusivamente para:

- selecionar datas no calendário;
- consultar leituras da Liturgia do dia;
- usar cache local quando a API estiver indisponível;
- apresentar o santo ou a celebração do dia;
- permitir narração das leituras;
- compartilhar o dia pelo WhatsApp.

Os links de “Liturgia” e “Ver calendário” no menu e na faixa diária apontam para `liturgia.html`.

## Como editar

| Quero mudar... | Arquivo |
|---|---|
| Textos e seções da página principal | `index.html` |
| Menu e conteúdo da página da Liturgia | `liturgia.html` |
| Dados de comunidades, pastorais, agenda e notícias | `js/script.js` |
| Comportamento da página principal | `js/script.js` |
| Calendário e consulta das leituras | `js/liturgia.js` |
| Cores, layout e responsividade | `css/style.css` |
| Uma imagem | Substitua o arquivo em `imgs/`, mantendo o mesmo nome |

## Vídeo institucional

O vídeo institucional usado no pop-up da história está em:

`videos/video-institucional.mp4`

O caminho é configurado em `js/script.js`, na função `showVideoNotice()`.

## Publicação

Envie a pasta inteira para o servidor web e mantenha a estrutura de diretórios. Abra `index.html` para a página principal ou `liturgia.html` diretamente para a Liturgia.

## Sistema de doacoes

O projeto inclui backend, cadastro de fiéis, painel administrativo, PIX/cartão pelo Mercado Pago, histórico, pendências, lembretes e gráficos.

### Instalação

```text
npm install
cp .env.example .env
npm run migrate
npm run create-admin
npm start
```

Configure no `.env`:

- `DATABASE_URL`: conexão PostgreSQL;
- `JWT_SECRET`: chave longa e aleatória;
- `MERCADO_PAGO_ACCESS_TOKEN`: token privado;
- `MERCADO_PAGO_WEBHOOK_SECRET`: segredo do webhook;
- `APP_URL`: URL pública HTTPS;
- `DATABASE_SSL=true` em produção, com certificado validado; configure `DATABASE_CA` se o provedor do PostgreSQL exigir um certificado CA específico. Use `DATABASE_SSL=false` apenas no PostgreSQL local de desenvolvimento.
- `ADMIN_BOOTSTRAP_EMAIL` e `ADMIN_BOOTSTRAP_PASSWORD`: conta inicial do administrador.

As páginas estarão disponíveis em `/donacao.html` e `/admin.html`. Os pagamentos serão confirmados no webhook do Mercado Pago e nenhum dado de cartão ficará armazenado pela paróquia.

### Demonstração estática no GitHub Pages

Em domínios `*.github.io`, as páginas de doação e administração usam automaticamente um modo de demonstração sem backend. Para testar localmente, abra `donacao.html?demo=1` e `admin.html?demo=1`.

- Acesso administrativo fictício: `admin@demo.local` / `Demo123!`.
- Cadastros e doações simuladas ficam somente no armazenamento local do navegador e não são compartilhados entre visitantes.
- Uma doação DEMO nunca processa PIX, cartão ou cobrança real.
- Não use dados pessoais reais nessa demonstração. O acesso administrativo é público e não protege dados reais.

## Serviços externos

- **Liturgia diária:** API em `liturgia.up.railway.app`, com fontes e proxies alternativos.
- **Rádios ao vivo:** transmissões das emissoras católicas.
- **WhatsApp, Instagram, Facebook, YouTube, Google Maps e Vatican News:** links externos.
 - **Mercado Pago:** pagamentos PIX e cartão da página de doações.

## Pontos que ainda precisam de conteúdo oficial

- Convite do grupo de WhatsApp em `index.html`;
- QR Code oficial em `imgs/pix/qr-code-pix.png`;
- Telefones e outros dados demonstrativos;
- Dados de aniversariantes.
