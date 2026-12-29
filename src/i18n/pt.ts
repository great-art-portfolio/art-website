import type { Strings } from "./en";

export const pt: Strings = {
  location: "Calgary, Alberta",
  meta: {
    siteTitle: "Barbara Straka — Pinturas originais",
    description:
      "Pinturas originais de natureza e abstratas, direto do ateliê da artista.",
  },
  layout: {
    retry: "Tentar de novo",
    loading: "A carregar…",
    photoFailed: "Não foi possível carregar a pintura.",
    formFailed: "O formulário não carregou. Nada foi enviado.",
    copyBeforeReload: "Copie o texto antes de recarregar a página.",
    skip: "Pular para o conteúdo",
    home: "Início — voltar à galeria",
    nav: "Principal",
    collection: "Coleção",
    about: "Sobre",
    notifyMe: "Avise-me",
    privacy: "Privacidade",
    privacyNote: "Sem rastreadores de publicidade",
    install: "Instalar o app da galeria",
    credits: "Créditos",
    language: "Idioma",
    readIn: "Ler este site em português",
    noThanks: "Agora não",
  },
  notify: {
    close: "Fechar avisos",
    title: "Não perca nenhuma pintura nova",
    body: "Receba um e-mail quando uma pintura nova for pendurada ou houver um evento. Cancele quando quiser, com um clique.",
    email: "Endereço de e-mail",
    join: "Entrar na lista",
    leave: "Sair da lista",
  },
  notifyClient: {
    badEmail: "Esse e-mail não parece certo — confira e tente de novo.",
    joining: "Entrando…",
    checkInbox: "Confira sua caixa de entrada — um toque confirma.",
    finishCheck:
      "Falta só um passo — conclua a verificação rápida acima e tente de novo.",
    failed: "Não deu certo — tente de novo daqui a pouco.",
    typeFirst: "Digite o endereço primeiro e depois toque em “Sair da lista”.",
    leaving: "Saindo…",
    left: "Pronto — esse endereço saiu da lista.",
    copied: "Copiado.",
    copyFailed: "Não deu para copiar — selecione o texto.",
    tapToCopy: "Toque para copiar esta mensagem",
  },
  home: {
    tagline: "Originais de natureza e abstratos, pintados à mão",
    headline: "Pinturas originais, direto do ateliê",
    lede: "Originais de natureza e abstratos, pintados à mão e vendidos direto do ateliê.",
    browse: "Ver a coleção",
    getNotified: "Receba avisos de obras novas",
    points: [
      ["Originais e reproduções", "pintados uma vez, impressos sob encomenda"],
      ["Direto", "do ateliê, sem comissão de galeria"],
      ["Enviado com cuidado", "combinado junto após a compra"],
    ],
    aboutEyebrow: "Do ateliê",
    aboutTitle: (place: string) => `Pintado em ${place}`,
    about: [
      "Barbara Straka pinta natureza e abstração em seu ateliê em Calgary — a luz das pradarias, águas tranquilas e estudos de cor que ficam em algum lugar entre a paisagem e o sentimento. Cada obra aqui nasce como original — a maioria também está disponível em reprodução.",
      "Tudo aqui é vendido direto do ateliê: o preço anunciado é o preço total, e o envio é combinado junto após a compra. Para perguntar sobre uma obra, abra-a e toque em <strong>Tem interesse?</strong> — sua mensagem vai direto para a artista.",
    ],
  },
  browse: {
    saved: "Favoritos",
    hint: "Toque no coração ao lado de uma obra para guardá-la aqui neste aparelho.",
    heart: "Favorito",
    previous: "Obra anterior",
    next: "Próxima obra",
    compare: "Comparar nesta sala",
    view: "Ver obra",
    detail: "Foto de detalhe",
    error: "Não foi possível carregar a foto. Tente de novo.",
  },
  gallery: {
    newest: "Pintura mais recente",
    ask: "Perguntar sobre esta obra →",
    availableLabel: "Pinturas disponíveis",
    eyebrow: "A coleção",
    title: "Obras disponíveis",
    count: (n: number) => (n === 1 ? `${n} obra` : `${n} obras`),
    soldLabel: "Pinturas vendidas",
    soldEyebrow: "Colecionadas",
    soldTitle: "Encontraram um lar",
    soldCount: (n: number) =>
      `${n} ${n === 1 ? "obra vendida" : "obras vendidas"}`,
    new: "Nova",
    sold: "Vendida",
  },
  painting: {
    back: "← Voltar à coleção",
    fullscreen: (title: string) => `Ver ${title} em tela cheia`,
    tapFullscreen: "Toque para ver em tela cheia",
    lightbox: "Pintura em tela cheia",
    closeFullscreen: "Fechar tela cheia",
    eyebrow: "Pintura original · peça única",
    print: "Impressão",
    soldNote: "Esta obra encontrou um lar.",
    priceOnRequest:
      "Preço sob consulta — mande uma mensagem abaixo para perguntar.",
    buyNow: (price: string) => `Comprar · ${price}`,
    payNote:
      "Cartão, Apple Pay ou Google Pay. Prefere Interac e-transfer (transferência bancária canadense), sem taxas de cartão? Pergunte abaixo e você receberá os detalhes por e-mail.",
    interested: "Tem interesse?",
    inquiryNeedsJs:
      "Para enviar uma mensagem, ative o JavaScript no navegador e recarregue esta página.",
    formTitle: "Perguntar sobre esta pintura",
    shipNote: "Envio combinado com a artista após a compra.",
    name: "Nome",
    email: "E-mail",
    message: "Mensagem",
    messageLimit: "Encurte sua mensagem para no máximo {limit} caracteres.",
    messagePlaceholder: "Olá, adorei esta obra…",
    send: "Enviar mensagem",
    roomShow: "Ver em uma sala",
    roomHide: "Ver a pintura",
    roomAlt: (title: string) => `${title} sobre um sofá em uma sala de estar`,
    roomTrue: "Tamanho real",
    wallTitle: "Experimente na sua parede",
    wallCamera: "Ver com a câmera",
    wallManual:
      "Use a câmera ou uma foto da parede. A galeria não recebe suas imagens.",
    wallShare: "Compartilhar prévia",
    wallSave: "Salvar prévia",
    wallShareFailed: "Não foi possível exportar a prévia. Tente novamente.",
    wallPlace: "Arraste o quadro e ajuste o tamanho. A escala é aproximada.",
    wallSize: "Tamanho do quadro",
    wallPhoto: "Escolher uma foto",
    wallBlocked: "Câmera indisponível. Escolha uma foto da sua parede.",
    wallInvalid: "Não foi possível abrir esta foto. Escolha outra.",
    wallQuickLook: "Se a pintura aparecer no chão, arraste-a até a parede.",
    wallTouch:
      "Mostrada em tamanho quase real. Toque em <strong>Ver na sua parede</strong> e aponte o celular para onde ela ficaria pendurada.",
    previewTitle: "Vista 3D",
    dragToRotate: "Arraste o quadro para girá-lo.",
    loading3D: "Carregando a vista 3D…",
    failed3D: "Não foi possível carregar a vista 3D.",
    frontView: "Vista frontal",
    resetView: "Redefinir vista",
    machineNote: "Título e descrição traduzidos automaticamente do inglês.",
    wallScan:
      "Escaneie este código com o celular para ver como o quadro ficaria na sua parede.",
  },
  paintingClient: {
    sending: "Enviando…",
    sent: "Obrigado — sua mensagem foi enviada para a artista.",
    unsentChanges: "Suas alterações não foram enviadas.",
    earlierSent:
      "Sua mensagem anterior foi enviada. Envie novamente para compartilhar as alterações.",
    queuedFailed:
      "Não foi possível enviar uma mensagem guardada. Envie-a novamente.",
    queuedExpired:
      "Uma mensagem expirou após 30 dias sem ser enviada. Envie-a novamente.",
    savedOffline:
      "Mensagem salva neste dispositivo. Tentaremos enviá-la novamente quando você estiver on-line.",
    checkUnavailable:
      "A verificação de spam não carregou. Verifique a conexão ou o bloqueador de conteúdo e tente novamente.",
    finishCheck:
      "Falta só um passo — conclua a verificação rápida acima e toque em “Enviar mensagem” de novo.",
    failed: "Não foi possível enviar — confira seu e-mail e tente de novo.",
    askQuestion: "Fazer uma pergunta",
    openingCheckout: "Abrindo o pagamento seguro…",
    checkoutUnavailable:
      "O pagamento não está disponível agora. Por favor, tente de novo.",
    viewOnWall: "Ver na sua parede",
    arMove: "Mova o telefone devagar",
    arStuck: "Aponte para o chão por um momento",
    arAim: "Aponte para a parede",
    arTap: "Toque para pendurá-lo aqui",
    arClose: "Fechar",
    arHint: "Aponte para um interruptor ou tomada na parede",
    arFailed: "A visualização na parede não abriu. Tente novamente.",
    arTryFallback: "Tentar de novo com a alternativa",
    share: "Compartilhar esta pintura",
    copyLink: "Copiar o link desta pintura",
    copied: "Copiado.",
    shareFailed: "Não deu para compartilhar — tente de novo.",
    copyFailed:
      "Não deu para copiar — mantenha pressionada a barra de endereço para copiar.",
  },
  privacy: {
    title: "Privacidade",
    description: "Como esta galeria trata suas informações.",
    intro:
      "Barbara Straka administra esta galeria em Calgary, Alberta. Você pode visitá-la sem criar uma conta. A galeria não vende dados pessoais nem usa rastreadores de publicidade.",
    sections: [
      {
        heading: "Ao visitar a galeria",
        paragraphs: [
          "A Cloudflare hospeda o site. O Cloudflare Web Analytics fornece estatísticas sobre páginas vistas, sites de origem, países e tipos de dispositivo sem usar cookies. O acesso ao ateliê privado usa um cookie.",
          "Seu navegador pode salvar favoritos, idioma, páginas e imagens neste dispositivo. A prévia na parede usa a câmera com sua permissão e pode abrir o visualizador da Apple ou do Google. A galeria não recebe imagens da câmera.",
          "O Cloudflare Turnstile verifica seu endereço IP e dados do navegador para filtrar spam nos formulários. Para corrigir falhas, o site pode registrar a página, o navegador, o identificador da solicitação e os detalhes do erro. A limpeza periódica exclui registros com mais de 90 dias.",
        ],
      },
      {
        heading: "Mensagens e compras",
        paragraphs: [
          "O formulário coleta seu nome, e-mail, mensagem, título da obra e idioma da página. O Resend envia a consulta por e-mail para que Barbara possa responder. Se o envio falhar, o navegador pode salvar a mensagem e tentar de novo. Limpar os dados do site pode apagar mensagens pendentes.",
          "A galeria guarda uma cópia de segurança no banco de dados. A cada nova consulta, o site tenta excluir as cópias com mais de 24 horas no caso das mensagens enviadas e mais de 30 dias nos demais casos. As cópias podem permanecer por mais tempo, inclusive no e-mail.",
          "Não inclua dados do cartão nas mensagens. Se o pagamento online estiver disponível, a Stripe o processa na própria página e compartilha os dados de contato e entrega com Barbara para atender ao pedido.",
        ],
      },
      {
        heading: "Novidades por e-mail",
        paragraphs: [
          "Quando você se inscreve ou recebe um convite de Barbara, o Resend envia um link de confirmação. Após a confirmação, o site adiciona seu endereço à lista no Resend. Para deixar de receber novidades sobre obras e eventos, use o link de cancelamento em um boletim ou escolha “Sair da lista” em “Avise-me”.",
        ],
      },
      {
        heading: "Onde seus dados são tratados",
        paragraphs: [
          "O Resend armazena dados de e-mail nos Estados Unidos. A Cloudflare e o Google, que fornece o Gmail de Barbara, também podem tratar dados fora do Canadá, inclusive nos Estados Unidos.",
          "Fale com Barbara para tirar dúvidas sobre privacidade, solicitar acesso aos seus dados ou a correção deles, ou consultar as políticas da galeria sobre serviços fora do Canadá.",
        ],
      },
    ],
    reply:
      "Se você recebeu um e-mail da galeria, pode responder a ele para falar com Barbara.",
    contact: "Usar o formulário de uma obra disponível",
  },
  credits: {
    title: "Créditos",
    description:
      "Os softwares e as fontes de código aberto usados nesta galeria, e suas licenças.",
    intro:
      "Esta galeria é feita com softwares e fontes livres e de código aberto. Seus criadores pedem que as licenças os acompanhem, então aqui estão elas, com gratidão.",
    licenceNote:
      "Os textos das licenças estão em inglês, como seus autores os escreveram.",
    uses: {
      fraunces: "A fonte dos títulos e dos nomes das pinturas.",
      caveat: "A letra manuscrita da assinatura e do bilhete do ateliê.",
      three: "Cria o modelo 3D por trás de “Ver na sua parede”.",
      modelViewer: "Mostra a pintura na sua parede em realidade aumentada.",
      lit: "Incluído dentro do <model-viewer>.",
      astro: "Constrói o site e faz cada pintura crescer até virar sua página.",
      zod: "Confere os dados do ateliê na entrada.",
      qrcode: "Desenha os cartões QR do ateliê, prontos para imprimir.",
    },
  },
  thanks: {
    title: "Obrigado",
    description: "Sua pintura está a caminho.",
    eyebrow: "Pagamento recebido",
    heading: "Obrigado!",
    lede: "A pintura é sua. A Stripe enviou o recibo por e-mail, e Barbara Straka vai entrar em contato por e-mail sobre o envio.",
    back: "Voltar à galeria",
  },
  notFound: {
    title: "Página não encontrada",
    description:
      "Esta página não existe. Veja a coleção de pinturas originais.",
    eyebrow: "Fora da parede — 404",
    heading: "Essa parede está vazia.",
    body: "A página que você procura não está aqui — talvez tenha mudado de lugar. A coleção fica por aqui:",
    browse: "Ver a coleção",
  },
  emailPages: {
    heading: "Avisos de pinturas novas",
    working: "Só um instante…",
    back: "Voltar à galeria",
    confirmNeedsLink:
      "Esta página precisa do link dela — entre pela caixa “Avise-me” e toque no e-mail que enviarmos.",
    confirmed: "Você está na lista — pinturas novas e eventos.",
    confirmFailed:
      "Esse link não funcionou — talvez tenha mais de uma semana. Entre de novo pela caixa “Avise-me”.",
    goodbyeNeedsLink:
      "Esta página precisa do link dela — ele vem em todo e-mail de pintura nova.",
    goodbye: "Você saiu da lista — não vai receber mais e-mails.",
    goodbyeFailed:
      "O link não funcionou. Tente o link de cancelamento da inscrição no último e-mail recebido.",
    retry:
      "Não foi possível confirmar a alteração. Abra o link do e-mail novamente daqui a um minuto.",
    revisited: "Voltar a esta página não altera suas preferências de e-mail.",
  },
  emails: {
    confirmSubject: "Confirme seus avisos do ateliê",
    confirm: (url: string) =>
      [
        "Alguém (esperamos que você) pediu para receber por e-mail",
        "as novas pinturas e eventos do ateliê de Barbara Straka.",
        "",
        "Confirme aqui:",
        url,
        "",
        "Se não foi você, ignore esta mensagem — ninguém entra na lista",
        "sem esse toque.",
      ].join("\n"),
    alreadySubject: "Você já está na lista do ateliê",
    already: [
      "Alguém (esperamos que você) pediu para receber os e-mails de novas pinturas",
      "de Barbara Straka, e este endereço já está na lista.",
      "Não precisa fazer nada — as novas pinturas e eventos continuarão chegando.",
      "",
      "Se não foi você, ignore esta mensagem.",
      "",
      "— Barbara",
    ].join("\n"),
    goodbyeSubject: "Removido da lista de novas pinturas",
    goodbye: [
      "Pronto — você não receberá mais e-mails do ateliê.",
      "Você pode voltar quando quiser pelo site.",
      "",
      "— Barbara",
    ].join("\n"),
  },
};
