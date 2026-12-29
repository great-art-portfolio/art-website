import type { Strings } from "./en";

export const es: Strings = {
  location: "Calgary, Alberta",
  meta: {
    siteTitle: "Barbara Straka — Pinturas originales",
    description:
      "Pinturas originales de naturaleza y abstractas, directo del estudio de la artista.",
  },
  layout: {
    retry: "Volver a intentar",
    loading: "Cargando…",
    photoFailed: "No se pudo cargar la pintura.",
    formFailed: "El formulario no se ha cargado. No se ha enviado nada.",
    copyBeforeReload: "Copia tu texto antes de recargar la página.",
    skip: "Saltar al contenido",
    home: "Inicio — volver a la galería",
    nav: "Principal",
    collection: "Colección",
    about: "Acerca de",
    notifyMe: "Avisarme",
    privacy: "Privacidad",
    privacyNote: "Sin rastreadores publicitarios",
    install: "Instalar la app de la galería",
    credits: "Créditos",
    language: "Idioma",
    readIn: "Leer este sitio en español",
    noThanks: "No, gracias",
  },
  notify: {
    close: "Cerrar avisos",
    title: "No se pierda ninguna pintura nueva",
    body: "Reciba un correo cuando se cuelgue una pintura nueva o haya un evento. Puede darse de baja cuando quiera, con un clic.",
    email: "Correo electrónico",
    join: "Unirme a la lista",
    leave: "Salir de la lista",
  },
  notifyClient: {
    badEmail: "Ese correo no parece correcto — revíselo e intente de nuevo.",
    joining: "Inscribiendo…",
    checkInbox: "Revise su bandeja de entrada — un toque basta para confirmar.",
    finishCheck:
      "Falta un paso — complete la verificación rápida de arriba e intente de nuevo.",
    failed: "No funcionó — intente de nuevo en un rato.",
    typeFirst:
      "Escriba primero la dirección y luego toque “Salir de la lista”.",
    leaving: "Saliendo…",
    left: "Listo — esa dirección ya no está en la lista.",
    copied: "Copiado.",
    copyFailed: "No se pudo copiar — mejor seleccione el texto.",
    tapToCopy: "Toque para copiar este mensaje",
  },
  home: {
    tagline: "Originales de naturaleza y abstractos, pintados a mano",
    headline: "Pinturas originales, desde el estudio",
    lede: "Originales de naturaleza y abstractos, pintados a mano y vendidos directamente desde el estudio.",
    browse: "Ver la colección",
    getNotified: "Reciba avisos de obras nuevas",
    points: [
      ["Originales y reproducciones", "pintados una vez, impresos por encargo"],
      ["Directo", "del estudio, sin comisión de galería"],
      ["Envío cuidadoso", "lo coordinamos juntos tras la compra"],
    ],
    aboutEyebrow: "Desde el estudio",
    aboutTitle: (place: string) => `Pintado en ${place}`,
    about: [
      "Barbara Straka pinta naturaleza y abstracción en su estudio de Calgary — luz de la pradera, aguas tranquilas y estudios de color que quedan en algún lugar entre el paisaje y el sentimiento. Cada obra aquí nace como un original — la mayoría también está disponible en reproducción.",
      "Todo aquí se vende directamente desde el estudio: el precio indicado es el precio completo, y el envío se coordina juntos después de la compra. Para preguntar por una obra, ábrala y toque <strong>¿Le interesa?</strong> — su mensaje le llega directo a la artista.",
    ],
  },
  browse: {
    saved: "Favoritos",
    hint: "Toca el corazón junto a una obra para guardarla aquí en este dispositivo.",
    heart: "Favorito",
    previous: "Obra anterior",
    next: "Obra siguiente",
    compare: "Comparar en esta sala",
    view: "Ver obra",
    detail: "Foto de detalle",
    error: "No se pudo cargar la foto. Inténtalo de nuevo.",
  },
  gallery: {
    newest: "La pintura más reciente",
    ask: "Preguntar por esta obra →",
    availableLabel: "Pinturas disponibles",
    eyebrow: "La colección",
    title: "Obras disponibles",
    count: (n: number) => (n === 1 ? `${n} obra` : `${n} obras`),
    soldLabel: "Pinturas vendidas",
    soldEyebrow: "Coleccionadas",
    soldTitle: "Ya encontraron hogar",
    soldCount: (n: number) =>
      `${n} ${n === 1 ? "obra vendida" : "obras vendidas"}`,
    new: "Nueva",
    sold: "Vendida",
  },
  painting: {
    back: "← Volver a la colección",
    fullscreen: (title: string) => `Ver ${title} en pantalla completa`,
    tapFullscreen: "Toque para ver en pantalla completa",
    lightbox: "Pintura en pantalla completa",
    closeFullscreen: "Cerrar pantalla completa",
    eyebrow: "Pintura original · obra única",
    print: "Impresión",
    soldNote: "Esta obra ya encontró hogar.",
    priceOnRequest: "Precio a consultar — escriba abajo para preguntar.",
    buyNow: (price: string) => `Comprar · ${price}`,
    payNote:
      "Tarjeta, Apple Pay o Google Pay. ¿Prefiere Interac e-transfer (transferencia bancaria canadiense), sin comisiones de tarjeta? Pregunte abajo y recibirá los datos por correo.",
    interested: "¿Le interesa?",
    inquiryNeedsJs:
      "Para enviar un mensaje, active JavaScript en su navegador y vuelva a cargar esta página.",
    formTitle: "Preguntar por esta pintura",
    shipNote: "El envío se coordina con la artista después de la compra.",
    name: "Nombre",
    email: "Correo electrónico",
    message: "Mensaje",
    messageLimit: "Acorta tu mensaje a un máximo de {limit} caracteres.",
    messagePlaceholder: "Hola, me encanta esta obra…",
    send: "Enviar consulta",
    roomShow: "Ver en una sala",
    roomHide: "Ver la pintura",
    roomAlt: (title: string) => `${title} sobre un sofá en una sala de estar`,
    roomTrue: "Tamaño real",
    wallTitle: "Pruébela en su pared",
    wallCamera: "Vista con cámara",
    wallManual:
      "Use la cámara o una foto de su pared. La galería no recibe sus imágenes.",
    wallShare: "Compartir vista previa",
    wallSave: "Guardar vista previa",
    wallShareFailed: "No se pudo exportar la vista previa. Inténtelo de nuevo.",
    wallPlace:
      "Arrastre el cuadro y ajuste su tamaño. La escala es aproximada.",
    wallSize: "Tamaño del cuadro",
    wallPhoto: "Elegir una foto",
    wallBlocked: "Cámara no disponible. Elija una foto de su pared.",
    wallInvalid: "No se pudo abrir esta foto. Elija otra.",
    wallQuickLook: "Si la obra aparece en el suelo, arrástrela hasta la pared.",
    wallTouch:
      "Se muestra casi a tamaño real. Toque <strong>Ver en su pared</strong> y apunte el teléfono hacia donde la colgaría.",
    previewTitle: "Vista 3D",
    dragToRotate: "Arrastra el cuadro para girarlo.",
    loading3D: "Cargando la vista 3D…",
    failed3D: "No se pudo cargar la vista 3D.",
    frontView: "Vista frontal",
    resetView: "Restablecer vista",
    machineNote: "Título y descripción traducidos automáticamente del inglés.",
    wallScan:
      "Escanee este código con su teléfono para ver cómo quedaría la obra en su pared.",
  },
  paintingClient: {
    sending: "Enviando…",
    sent: "Gracias — su mensaje fue enviado a la artista.",
    unsentChanges: "Sus cambios no se han enviado.",
    earlierSent:
      "Se envió su mensaje anterior. Vuelva a enviarlo para compartir los cambios.",
    queuedFailed: "No se pudo enviar un mensaje guardado. Vuelve a enviarlo.",
    queuedExpired:
      "Un mensaje caducó a los 30 días sin haberse enviado. Vuelve a enviarlo.",
    savedOffline:
      "Mensaje guardado en este dispositivo. Volveremos a intentar enviarlo automáticamente cuando tengas conexión.",
    checkUnavailable:
      "No se cargó la verificación antispam. Revisa tu conexión o el bloqueador de contenido y vuelve a intentarlo.",
    finishCheck:
      "Falta un paso — complete la verificación rápida de arriba y toque “Enviar consulta” otra vez.",
    failed:
      "No se pudo enviar — revise su correo electrónico e intente de nuevo.",
    askQuestion: "Hacer una pregunta",
    openingCheckout: "Abriendo el pago seguro…",
    checkoutUnavailable:
      "El pago no está disponible en este momento. Por favor, intente de nuevo.",
    viewOnWall: "Ver en su pared",
    arMove: "Mueva el teléfono despacio",
    arStuck: "Apunte al suelo un momento",
    arAim: "Apunte a la pared",
    arTap: "Toque para colgarlo aquí",
    arClose: "Cerrar",
    arHint: "Apunte a un interruptor o enchufe de la pared",
    arFailed: "La vista en la pared no se abrió. Inténtelo de nuevo.",
    arTryFallback: "Reintentar con la alternativa",
    share: "Compartir esta pintura",
    copyLink: "Copiar el enlace de esta pintura",
    copied: "Copiado.",
    shareFailed: "No se pudo compartir — intente de nuevo.",
    copyFailed:
      "No se pudo copiar — mantenga presionada la barra de direcciones para copiarlo.",
  },
  privacy: {
    title: "Privacidad",
    description: "Cómo esta galería maneja su información.",
    intro:
      "Barbara Straka dirige esta galería en Calgary, Alberta. Puede visitarla sin crear una cuenta. La galería no vende datos personales ni usa rastreadores publicitarios.",
    sections: [
      {
        heading: "Visitas a la galería",
        paragraphs: [
          "Cloudflare aloja el sitio. Cloudflare Web Analytics ofrece estadísticas sobre las páginas vistas, los sitios de procedencia, los países y los tipos de dispositivo sin usar cookies. El acceso al estudio privado requiere una cookie.",
          "Su navegador puede guardar sus favoritos, el idioma elegido, páginas e imágenes en este dispositivo. La vista previa en la pared usa la cámara con su permiso y puede abrir el visor de Apple o Google. La galería no recibe imágenes de la cámara.",
          "Cloudflare Turnstile comprueba su dirección IP y datos del navegador para filtrar el spam en los formularios. Para solucionar problemas, el sitio puede registrar la página, el navegador, el identificador de la solicitud y los detalles del error. Una limpieza periódica elimina los registros de más de 90 días.",
        ],
      },
      {
        heading: "Mensajes y compras",
        paragraphs: [
          "El formulario recoge su nombre, correo electrónico, mensaje, título de la obra e idioma de la página. Resend envía la consulta a Barbara por correo electrónico para que pueda responderle. Si el envío falla, su navegador puede guardar el mensaje y volver a intentarlo. Borrar los datos del sitio puede eliminar los mensajes pendientes.",
          "La galería guarda una copia de respaldo en su base de datos. Al llegar otra consulta, el sitio intenta eliminar las copias de más de 24 horas en el caso de los mensajes enviados y de más de 30 días para los demás. Las copias pueden conservarse más tiempo, incluso en el correo.",
          "No incluya datos de tarjetas en los mensajes. Si está disponible el pago en línea, Stripe lo procesa en su propia página y facilita a Barbara los datos de contacto y envío para tramitar el pedido.",
        ],
      },
      {
        heading: "Novedades por correo",
        paragraphs: [
          "Cuando se inscribe o Barbara le envía una invitación, Resend le manda un enlace de confirmación. Una vez que confirma, el sitio añade su dirección a la lista en Resend. Para dejar de recibir novedades sobre obras y eventos, use el enlace para darse de baja en un boletín o elija «Salir de la lista» en «Avisarme».",
        ],
      },
      {
        heading: "Dónde se tratan sus datos",
        paragraphs: [
          "Resend almacena los datos de correo electrónico en Estados Unidos. Cloudflare y Google, proveedor del buzón de Gmail de Barbara, también pueden tratar datos fuera de Canadá, incluso en Estados Unidos.",
          "Póngase en contacto con Barbara para consultar sobre privacidad, solicitar acceso a sus datos o su corrección, o pedir las políticas de la galería sobre servicios fuera de Canadá.",
        ],
      },
    ],
    reply:
      "Si ha recibido un correo de la galería, puede responder para contactar con Barbara.",
    contact: "Usar el formulario de una obra disponible",
  },
  credits: {
    title: "Créditos",
    description:
      "El software y las tipografías de código abierto con que está hecha esta galería, y sus licencias.",
    intro:
      "Esta galería está hecha con software y tipografías libres y de código abierto. Sus creadores piden que sus licencias los acompañen, así que aquí están, con agradecimiento.",
    licenceNote:
      "Los textos de las licencias están en inglés, tal como los escribieron sus autores.",
    uses: {
      fraunces:
        "La tipografía de los títulos y de los nombres de las pinturas.",
      caveat: "La letra manuscrita de la firma y de la nota del estudio.",
      three: "Construye el modelo 3D detrás de “Ver en su pared”.",
      modelViewer: "Muestra la pintura en su pared con realidad aumentada.",
      lit: "Incluido dentro de <model-viewer>.",
      astro:
        "Construye el sitio y hace que cada pintura crezca hasta su página.",
      zod: "Revisa los datos del estudio cuando entran.",
      qrcode: "Dibuja las tarjetas QR imprimibles del estudio.",
    },
  },
  thanks: {
    title: "Gracias",
    description: "Su pintura va en camino.",
    eyebrow: "Pago recibido",
    heading: "¡Gracias!",
    lede: "La pintura es suya. Stripe le envió el recibo por correo, y Barbara Straka le escribirá para coordinar el envío.",
    back: "Volver a la galería",
  },
  notFound: {
    title: "Página no encontrada",
    description:
      "Esta página no existe. Mejor explore la colección de pinturas originales.",
    eyebrow: "Fuera de la pared — 404",
    heading: "Esa pared está vacía.",
    body: "La página que busca no está aquí — puede que se haya movido. La colección está por aquí:",
    browse: "Ver la colección",
  },
  emailPages: {
    heading: "Avisos de pinturas nuevas",
    working: "Un momento…",
    back: "Volver a la galería",
    confirmNeedsLink:
      "Esta página necesita su enlace — únase desde cualquier ventana “Avisarme” y toque el correo que le enviamos.",
    confirmed: "Ya está en la lista — pinturas nuevas y eventos.",
    confirmFailed:
      "Ese enlace no funcionó — puede que tenga más de una semana. Vuelva a unirse desde cualquier ventana “Avisarme”.",
    goodbyeNeedsLink:
      "Esta página necesita su enlace — viene dentro de cada correo de pintura nueva.",
    goodbye: "Ya no está en la lista — no recibirá más correos.",
    goodbyeFailed:
      "Ese enlace no funcionó. Pruebe el enlace para darse de baja del último correo que recibió.",
    retry:
      "No pudimos confirmar el cambio. Vuelva a abrir el enlace del correo en un minuto.",
    revisited: "Volver a esta página no cambia sus preferencias de correo.",
  },
  emails: {
    confirmSubject: "Confirme sus avisos del estudio",
    confirm: (url: string) =>
      [
        "Alguien (esperamos que usted) pidió recibir por correo",
        "las nuevas pinturas y eventos del estudio de Barbara Straka.",
        "",
        "Confirme aquí:",
        url,
        "",
        "Si no fue usted, ignore este mensaje: nadie entra en la lista",
        "sin ese toque.",
      ].join("\n"),
    alreadySubject: "Ya está en la lista del estudio",
    already: [
      "Alguien (esperamos que usted) pidió recibir los correos de nuevas pinturas",
      "de Barbara Straka, y esta dirección ya está en la lista.",
      "No tiene que hacer nada: las nuevas pinturas y eventos seguirán llegando.",
      "",
      "Si no fue usted, ignore este mensaje.",
      "",
      "— Barbara",
    ].join("\n"),
    goodbyeSubject: "Eliminado de la lista de nuevas pinturas",
    goodbye: [
      "Listo: ya no recibirá más correos del estudio.",
      "Puede volver a unirse cuando quiera desde el sitio.",
      "",
      "— Barbara",
    ].join("\n"),
  },
};
