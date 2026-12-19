export const original = {
      es: {
        langName: 'Español',
        slogan: 'Todos los sabores. Un solo lugar.',
        topbarLogin: 'Ingresar',
        qrLabel: 'Ver menú',
        heroLine1: 'Gestiona tu',
        heroLine2: 'restaurante',
        heroLine3Start: 'de forma ',
        heroLine3Accent: 'simple',
        heroLine4: 'y profesional',
        heroSubtitle:
          'Menús digitales, pedidos en tiempo real, control de mesas, cocina y mucho más.',
        heroBtnRegister: 'Registrar mi empresa',
        heroBtnTour: 'Conocer Riboyo',
        tourTitle: 'Recorrido rápido · Etapa A',
        tourDesc:
          'Controla salón, barra y comandas de cocina en una sola pantalla sincronizada.',
        tourAction: 'Probar ahora',
        pillars: [
          { title: 'Menú digital', sub: 'Con código QR', detail: 'Comparte tu carta digital y actualízala sin imprimir.' },
          { title: 'Mesas', sub: 'En tiempo real', detail: 'Consulta el estado de cada mesa y mantén el salón sincronizado.' },
          { title: 'Cocina y bar', sub: 'Coordinación eficiente', detail: 'Envía las comandas al equipo correcto y reduce los tiempos de espera.' },
          { title: 'Reportes', sub: 'Información para crecer', detail: 'Consulta los datos clave de tu operación para tomar mejores decisiones.' },
        ],
        or: 'o',
        modes: {
          login: {
            heading: 'Iniciar sesión',
            subheading: 'Accede a tu cuenta.',
            companyLabel: 'Nombre de tu empresa o restaurante',
            emailLabel: 'Correo electrónico',
            emailPlaceholder: 'nombre@ejemplo.com',
            passwordLabel: 'Contraseña',
            passwordPlaceholder: 'Introduce tu contraseña',
            forgot: '¿Olvidaste tu contraseña?',
            submit: 'Ingresar',
            footerTitle: '¿Todavía no tienes una cuenta?',
            footerDesc: 'Comienza con Riboyo.',
            footerBtn: 'Registrar mi empresa',

          },
          register: {
            heading: 'Registrar mi empresa',
            subheading:
              'Crea tu cuenta en Riboyo.',
            companyLabel: 'Nombre de tu empresa o restaurante',
            emailLabel: 'Correo electrónico corporativo',
            emailPlaceholder: 'propietario@turestaurante.com',
            passwordLabel: 'Crear contraseña',
            passwordPlaceholder: 'Mínimo 8 caracteres',
            forgot: '',
            submit: 'Crear cuenta de empresa',
            footerTitle: '¿Ya tienes una cuenta activa?',
            footerDesc: 'Accede a tu cuenta.',
            footerBtn: 'Ingresar',

          },
          recover: {
            heading: 'Recuperar contraseña',
            subheading:
              'Te enviaremos un enlace seguro para restablecer el acceso a tu cuenta.',
            companyLabel: '',
            emailLabel: 'Correo electrónico asociado',
            emailPlaceholder: 'nombre@ejemplo.com',
            passwordLabel: '',
            passwordPlaceholder: '',
            forgot: '',
            submit: 'Enviar enlace de recuperación',
            footerTitle: '¿Recordaste tu contraseña?',
            footerDesc: 'Vuelve al acceso principal de tu restaurante.',
            footerBtn: 'Ingresar',

          },
        },
      },
      en: {
        langName: 'English',
        slogan: 'All flavors. One single place.',
        topbarLogin: 'Sign in',
        qrLabel: 'View menu',
        heroLine1: 'Manage your',
        heroLine2: 'restaurant',
        heroLine3Start: 'in a ',
        heroLine3Accent: 'simple',
        heroLine4: '& professional way',
        heroSubtitle:
          'Digital menus, real-time orders, table management, kitchen coordination and more.',
        heroBtnRegister: 'Register my company',
        heroBtnTour: 'Explore Riboyo',
        tourTitle: 'Quick tour · Stage A',
        tourDesc:
          'Manage floor tables, bar tickets, and kitchen orders on one unified screen.',
        tourAction: 'Try now',
        pillars: [
          { title: 'Digital menu', sub: 'With QR code', detail: 'Share your digital menu and update it without reprinting.' },
          { title: 'Table control', sub: 'In real time', detail: 'See every table status and keep the floor synchronized.' },
          { title: 'Kitchen & bar', sub: 'Efficient coordination', detail: 'Route orders to the right team and reduce waiting times.' },
          { title: 'Reports', sub: 'Insights to grow', detail: 'Review key operating data to make better decisions.' },
        ],
        or: 'or',
        modes: {
          login: {
            heading: 'Sign in',
            subheading: 'Access your account.',
            companyLabel: 'Company or restaurant name',
            emailLabel: 'Email address',
            emailPlaceholder: 'name@example.com',
            passwordLabel: 'Password',
            passwordPlaceholder: 'Enter your password',
            forgot: 'Forgot your password?',
            submit: 'Sign in',
            footerTitle: "Don't have an account yet?",
            footerDesc: 'Get started with Riboyo.',
            footerBtn: 'Register my company',

          },
          register: {
            heading: 'Register my company',
            subheading:
              'Create your Riboyo account.',
            companyLabel: 'Company or restaurant name',
            emailLabel: 'Work email address',
            emailPlaceholder: 'owner@yourrestaurant.com',
            passwordLabel: 'Create password',
            passwordPlaceholder: 'Minimum 8 characters',
            forgot: '',
            submit: 'Create company account',
            footerTitle: 'Already have an active account?',
            footerDesc: 'Access your account.',
            footerBtn: 'Sign in',

          },
          recover: {
            heading: 'Recover password',
            subheading:
              'We will send a secure link to reset access to your account.',
            companyLabel: '',
            emailLabel: 'Associated email address',
            emailPlaceholder: 'name@example.com',
            passwordLabel: '',
            passwordPlaceholder: '',
            forgot: '',
            submit: 'Send recovery link',
            footerTitle: 'Remembered your password?',
            footerDesc: 'Return to your main restaurant sign-in.',
            footerBtn: 'Sign in',

          },
        },
      },
    };
export const hero = { ...original, ...{
  "fr": {
    "heroLine1": "Gérez votre",
    "heroLine2": "restaurant",
    "heroLine3Start": "de façon ",
    "heroLine3Accent": "simple",
    "heroLine4": "et professionnelle",
    "heroSubtitle": "Menus numériques, commandes en temps réel, tables et cuisine.",
    "heroBtnTour": "Découvrir Riboyo",
    "tourTitle": "Visite rapide",
    "tourDesc": "Suivez la salle, le bar et la cuisine sur un seul écran.",
    "tourAction": "Essayer",
    "qrLabel": "Voir le menu",
    "or": "ou",
    "pillars": [
      {
        "title": "Menu numérique",
        "sub": "Avec code QR"
      },
      {
        "title": "Gestion des tables",
        "sub": "En temps réel"
      },
      {
        "title": "Cuisine et bar",
        "sub": "Coordination efficace"
      },
      {
        "title": "Rapports",
        "sub": "Pour progresser"
      }
    ]
  },
  "ht": {
    "heroLine1": "Jere",
    "heroLine2": "restoran ou",
    "heroLine3Start": "yon fason ",
    "heroLine3Accent": "senp",
    "heroLine4": "ak pwofesyonèl",
    "heroSubtitle": "Meni dijital, kòmand an tan reyèl, jesyon tab ak kwizin.",
    "heroBtnTour": "Dekouvri Riboyo",
    "tourTitle": "Ti vizit",
    "tourDesc": "Jere sal, bar ak kwizin sou yon sèl ekran.",
    "tourAction": "Eseye",
    "qrLabel": "Gade meni",
    "or": "oswa",
    "pillars": [
      {
        "title": "Meni dijital",
        "sub": "Avèk kòd QR"
      },
      {
        "title": "Jesyon tab",
        "sub": "An tan reyèl"
      },
      {
        "title": "Kwizin ak bar",
        "sub": "Bon kowòdinasyon"
      },
      {
        "title": "Rapò",
        "sub": "Pou grandi"
      }
    ]
  },
  "pt": {
    "heroLine1": "Gerencie seu",
    "heroLine2": "restaurante",
    "heroLine3Start": "de forma ",
    "heroLine3Accent": "simples",
    "heroLine4": "e profissional",
    "heroSubtitle": "Menus digitais, pedidos em tempo real, controle de mesas e cozinha.",
    "heroBtnTour": "Conhecer Riboyo",
    "tourTitle": "Tour rápido",
    "tourDesc": "Controle salão, bar e cozinha em uma tela.",
    "tourAction": "Experimentar",
    "qrLabel": "Ver cardápio",
    "or": "ou",
    "pillars": [
      {
        "title": "Menu digital",
        "sub": "Com código QR"
      },
      {
        "title": "Controle de mesas",
        "sub": "Em tempo real"
      },
      {
        "title": "Cozinha e bar",
        "sub": "Coordenação eficiente"
      },
      {
        "title": "Relatórios",
        "sub": "Dados para crescer"
      }
    ]
  },
  "it": {
    "heroLine1": "Gestisci il tuo",
    "heroLine2": "ristorante",
    "heroLine3Start": "in modo ",
    "heroLine3Accent": "semplice",
    "heroLine4": "e professionale",
    "heroSubtitle": "Menu digitali, ordini in tempo reale, gestione tavoli e cucina.",
    "heroBtnTour": "Scopri Riboyo",
    "tourTitle": "Tour rapido",
    "tourDesc": "Gestisci sala, bar e cucina da un unico schermo.",
    "tourAction": "Prova",
    "qrLabel": "Vedi menu",
    "or": "o",
    "pillars": [
      {
        "title": "Menu digitale",
        "sub": "Con codice QR"
      },
      {
        "title": "Gestione tavoli",
        "sub": "In tempo reale"
      },
      {
        "title": "Cucina e bar",
        "sub": "Coordinamento efficace"
      },
      {
        "title": "Report",
        "sub": "Dati per crescere"
      }
    ]
  }
} };
