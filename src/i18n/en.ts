/** Every word buyers read on the public site, in English. Each other
 * language file has this exact shape, so a missing line is a type error.
 * Strings with markup (<strong>) are rendered as HTML; they are ours, never
 * visitor input. Names (the artist, her paintings, the fonts and
 * libraries) aren't translated here: paintings get their own translations,
 * written by the studio when she saves. */
export const en = {
  /** "Calgary, Alberta", as written in this language. */
  location: "Calgary, Alberta",
  meta: {
    siteTitle: "Barbara Straka — Original Paintings",
    description:
      "Original nature and abstract paintings, direct from the artist's studio.",
  },
  layout: {
    retry: "Try again",
    loading: "Loading…",
    photoFailed: "The painting couldn’t load.",
    formFailed: "This form hasn’t loaded. Nothing was sent.",
    copyBeforeReload: "Copy your text before reloading this page.",
    skip: "Skip to content",
    home: "Home — back to the gallery",
    nav: "Main",
    collection: "Collection",
    about: "About",
    notifyMe: "Notify me",
    privacy: "Privacy",
    privacyNote: "No advertising trackers",
    install: "Install the gallery app",
    credits: "Credits",
    language: "Language",
    /** Offered, in this language, to a visitor whose browser prefers it. */
    readIn: "Read this site in English",
    noThanks: "No thanks",
  },
  notify: {
    close: "Close notifications",
    title: "Never miss a new painting",
    body: "Get an email when a new painting is hung or an event comes up. Unsubscribe any time with one click.",
    email: "Email address",
    join: "Join the list",
    leave: "Leave the list",
  },
  /** Said by the sign-up box's script. */
  notifyClient: {
    badEmail: "That email doesn't look right — check it and try again.",
    joining: "Joining…",
    checkInbox: "Check your inbox — one tap confirms it.",
    finishCheck:
      "One more step — finish the quick check above, then try again.",
    failed: "That didn't work — try again in a bit.",
    typeFirst: "Type the address first, then Leave the list.",
    leaving: "Leaving…",
    left: "Done — that address is off the list.",
    copied: "Copied.",
    copyFailed: "Couldn't copy — select the text instead.",
    tapToCopy: "Tap to copy this message",
  },
  home: {
    tagline: "Nature & abstract originals, painted by hand",
    headline: "Original paintings, from the studio",
    lede: "Nature and abstract originals, painted by hand and sold directly from the studio.",
    browse: "Browse the collection",
    getNotified: "Get notified of new work",
    points: [
      ["Originals & prints", "painted once, printed to order"],
      ["Direct", "from the studio, no gallery markup"],
      ["Shipped with care", "arranged together after purchase"],
    ],
    aboutEyebrow: "From the studio",
    aboutTitle: (place: string) => `Painted in ${place}`,
    about: [
      "Barbara Straka paints nature and abstraction from her Calgary studio — prairie light, quiet water, and colour studies that sit somewhere between landscape and feeling. Every piece here starts as an original — most are also available as prints.",
      "Everything here sells directly from the studio: the listed price is the full price, and shipping is arranged together after purchase. To ask about a piece, open it and tap <strong>Interested?</strong> — your note goes straight to the artist.",
    ],
  },
  browse: {
    saved: "Favourites",
    hint: "Tap the heart beside a painting to keep it here on this device.",
    heart: "Favourite",
    previous: "Previous painting",
    next: "Next painting",
    compare: "Compare in this room",
    view: "View painting",
    detail: "Detail photo",
    error: "Could not load this photo. Please try again.",
  },
  gallery: {
    newest: "Newest painting",
    ask: "Ask about this piece →",
    availableLabel: "Available paintings",
    eyebrow: "The collection",
    title: "Available works",
    count: (n: number) => `${n} ${n === 1 ? "work" : "works"}`,
    soldLabel: "Sold paintings",
    soldEyebrow: "Collected",
    soldTitle: "Found their homes",
    soldCount: (n: number) => `${n} ${n === 1 ? "work" : "works"} sold`,
    new: "New",
    sold: "Sold",
  },
  painting: {
    back: "← Back to the collection",
    fullscreen: (title: string) => `View ${title} fullscreen`,
    tapFullscreen: "Tap to view fullscreen",
    lightbox: "Painting fullscreen view",
    closeFullscreen: "Close fullscreen",
    eyebrow: "Original painting · one of a kind",
    print: "Print",
    soldNote: "This piece has found a home.",
    priceOnRequest: "Price on request — send a note below to ask.",
    buyNow: (price: string) => `Buy now · ${price}`,
    payNote:
      "Card, Apple Pay, or Google Pay. Prefer Interac e-transfer, with no card fees? Ask below and you'll get the details by email.",
    interested: "Interested?",
    inquiryNeedsJs:
      "To send a message, enable JavaScript in your browser and reload this page.",
    formTitle: "Ask about this painting",
    shipNote: "Shipping arranged with the artist after purchase.",
    name: "Name",
    email: "Email",
    message: "Message",
    messageLimit: "Please shorten your message to {limit} characters or fewer.",
    messagePlaceholder: "Hi, I love this piece…",
    send: "Send inquiry",
    roomShow: "See it in a room",
    roomHide: "Show the painting",
    roomAlt: (title: string) => `${title} above a sofa in a living room`,
    roomTrue: "True size",
    wallTitle: "Try it on your wall",
    wallCamera: "Preview with camera",
    wallManual:
      "Use your camera or a photo of your wall. The gallery never receives your images.",
    wallShare: "Share preview",
    wallSave: "Save preview",
    wallShareFailed: "Couldn’t export the preview. Please try again.",
    wallPlace: "Drag the painting and adjust its size. Scale is approximate.",
    wallSize: "Painting size",
    wallPhoto: "Choose a photo",
    wallBlocked: "Camera unavailable. Choose a photo of your wall.",
    wallInvalid: "This photo couldn’t open. Choose another one.",
    wallQuickLook:
      "If the painting appears on the floor, drag it onto the wall.",
    wallTouch:
      "Shown about true size. Tap <strong>View on your wall</strong>, then point your phone where it would hang.",
    previewTitle: "3D preview",
    dragToRotate: "Drag to rotate the painting.",
    loading3D: "Loading 3D preview…",
    failed3D: "The 3D preview couldn’t load.",
    frontView: "Front view",
    resetView: "Reset view",
    /** Under a painting's title and description in other languages. */
    machineNote: "Title and description translated automatically from English.",
    wallScan:
      "Scan this code with your phone to try the painting on your wall.",
  },
  /** Said by the painting page's script. */
  paintingClient: {
    sending: "Sending…",
    sent: "Thanks — your note has been sent to the artist.",
    unsentChanges: "Your changes haven’t been sent.",
    earlierSent:
      "Your earlier note was sent. Send again to share these changes.",
    queuedFailed: "A saved message couldn’t be sent. Please send it again.",
    queuedExpired:
      "A message expired after 30 days without being sent. Please send it again.",
    savedOffline:
      "Saved on this device. We’ll retry automatically when you’re online.",
    checkUnavailable:
      "The spam check didn’t load. Check your connection or content blocker, then try again.",
    finishCheck:
      "One more step — finish the quick check above, then tap Send inquiry again.",
    failed: "That didn't go through — check your email address and try again.",
    askQuestion: "Ask a question",
    openingCheckout: "Opening secure checkout…",
    checkoutUnavailable:
      "Checkout isn't available right now. Please try again.",
    viewOnWall: "View on your wall",
    arMove: "Move your phone slowly",
    arStuck: "Point at the floor for a moment",
    arAim: "Point at the wall",
    arTap: "Tap to hang it here",
    arClose: "Close",
    arHint: "Point at a switch or outlet on the wall",
    arFailed: "The wall view didn't open. Please try again.",
    arTryFallback: "Try again with fallback",
    share: "Share this painting",
    copyLink: "Copy the link to this painting",
    copied: "Copied.",
    shareFailed: "Couldn't share — try again.",
    copyFailed: "Couldn't copy — hold the address bar to copy it.",
  },
  privacy: {
    title: "Privacy",
    description: "How this gallery handles your information.",
    intro:
      "Barbara Straka runs this gallery in Calgary, Alberta. You can browse without an account. The gallery doesn’t sell personal information or use advertising trackers.",
    sections: [
      {
        heading: "Browsing the gallery",
        paragraphs: [
          "Cloudflare hosts the site. Cloudflare Web Analytics measures page views, referring sites, countries and device types without cookies. Signing in to the private studio uses a cookie.",
          "Your browser can save favourites, your language choice, pages and images on this device. The wall preview uses your camera with permission and may open Apple’s or Google’s viewer. The gallery doesn’t receive camera images.",
          "Cloudflare Turnstile checks your IP address and browser details to filter spam on forms. To troubleshoot errors, the site can log the page, browser, request ID and error details. Periodic cleanup removes logs older than 90 days.",
        ],
      },
      {
        heading: "Messages and purchases",
        paragraphs: [
          "The inquiry form collects your name, email address, message, the painting’s title and the language of the page. Resend emails the inquiry to Barbara so she can reply. If sending fails, your browser may save your message and retry. Clearing site data can erase unsent messages.",
          "The gallery keeps a delivery backup in its database. When a new inquiry arrives, the site tries to remove backups older than 24 hours for sent messages and 30 days for other messages. Copies can remain longer, including in email.",
          "Please leave card details out of messages. If online checkout is available, Stripe takes payment on its own page and shares contact and shipping details with Barbara to fulfil your order.",
        ],
      },
      {
        heading: "Email updates",
        paragraphs: [
          "When you sign up or Barbara invites you, Resend sends a confirmation link. The site adds your address to the list in Resend after confirmation. To stop updates about paintings and events, use the unsubscribe link in an update or choose “Leave the list” under “Notify me”.",
        ],
      },
      {
        heading: "Where your information goes",
        paragraphs: [
          "Resend stores email data in the United States. Cloudflare and Google, which provides Barbara’s Gmail inbox, may also process data outside Canada, including in the United States.",
          "You can ask Barbara about privacy, request access to your information, ask for a correction or request the gallery’s policies on services outside Canada.",
        ],
      },
    ],
    reply:
      "If you have an email from the gallery, you can reply to it to reach Barbara.",
    contact: "Use the inquiry form on an available painting",
  },
  credits: {
    title: "Credits",
    description:
      "The open-source software and fonts this gallery is built with, and their licences.",
    intro:
      "This gallery is built with free, open-source software and fonts. Their makers ask that their licences travel with them, so here they are, with thanks.",
    /** The licences themselves stay in English, as written. */
    licenceNote: "Licence texts are in English, as their authors wrote them.",
    uses: {
      fraunces: "The typeface for headings and painting titles.",
      caveat: "The handwriting in the signature and the studio note.",
      three:
        "Builds the 3D model for “Try it on your wall”, the AR wall preview.",
      modelViewer:
        "Shows that wall preview, and hangs it on your real wall in AR.",
      lit: "Bundled inside <model-viewer>.",
      astro: "Builds the site, and makes each painting grow into its page.",
      zod: "Checks the studio's data on its way in.",
      qrcode: "Draws the studio's printable QR cards.",
    },
  },
  thanks: {
    title: "Thank you",
    description: "Your painting is on its way.",
    eyebrow: "Payment received",
    heading: "Thank you!",
    lede: "The painting is yours. Stripe has emailed your receipt, and Barbara Straka will be in touch by email about shipping.",
    back: "Back to the gallery",
  },
  notFound: {
    title: "Not found",
    description:
      "This page doesn't exist. Browse the collection of original paintings instead.",
    eyebrow: "Off the wall — 404",
    heading: "That wall is empty.",
    body: "The page you're looking for isn't here — it may have moved. The collection is this way:",
    browse: "Browse the collection",
  },
  emailPages: {
    heading: "New-painting alerts",
    working: "Working…",
    back: "Back to the gallery",
    confirmNeedsLink:
      "This page needs its link — join from any Notify me box and tap the email we send.",
    confirmed: "You're on the list — new paintings and events.",
    confirmFailed:
      "That link didn't work — it may be older than a week. Join again from any Notify me box.",
    goodbyeNeedsLink:
      "This page needs its link — it arrives inside every new-painting email.",
    goodbye: "You've been removed — no more emails.",
    goodbyeFailed:
      "That link didn't work. Try the unsubscribe link in your latest email.",
    retry:
      "We couldn't confirm the change. Open the link in your email again in a minute.",
    revisited: "Returning to this page doesn’t change your email preferences.",
  },
  /** Emails to visitors who join or leave her list, in the language
   * they read the site in. Plain text, one line per item. */
  emails: {
    confirmSubject: "Confirm your studio alerts",
    confirm: (url: string) =>
      [
        "Someone (hopefully you) asked for new paintings and events",
        "by email from Barbara Straka's studio.",
        "",
        "Confirm here:",
        url,
        "",
        "If that wasn't you, ignore this — nothing joins the list",
        "without the tap.",
      ].join("\n"),
    alreadySubject: "You're already on the studio list",
    already: [
      "Someone (hopefully you) asked to join Barbara Straka's",
      "new-painting emails, and this address is already on the list.",
      "Nothing to do — new paintings and events will keep arriving.",
      "",
      "If that wasn't you, ignore this.",
      "",
      "— Barbara",
    ].join("\n"),
    goodbyeSubject: "Removed from the new-painting list",
    goodbye: [
      "You've been removed — no more emails from the studio.",
      "Rejoin any time from any Notify me box.",
      "",
      "— Barbara",
    ].join("\n"),
  },
};

/** The shape every language file follows. */
export type Strings = typeof en;
