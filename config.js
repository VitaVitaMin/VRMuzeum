/* =============================================================================
   config.js — Контент виртуального музея
   -----------------------------------------------------------------------------
   Здесь меняется ВСЁ содержимое: залы, панорамы, экспонаты и переходы.
   Координаты маркеров задаются в метрах: "x y z" (например "2 0 -3").
   Панорамы и картинки кладутся в папку assets/ — их список (и добавление
   экспонатов по ним) управляет модуль «📦 Раскладка» (museum-admin.js).
   ============================================================================= */
const CONFIG = {
  "startRoom": "room1",
  "meta": {
    "title": "Виртуальный Музей 360",
    "edition": "VR-издание 2.0",
    "subtitle": "Интерактивная прогулка по залам"
  },
  "settings": {
    "gazeDuration": 1500,
    "eyeSeparation": 0.063,
    "transitionDuration": 420,
    "markerScalePC": 1,
    "markerScaleMobile": 1.15,
    "labelVisibleDistance": 9,
    "reduceMotion": false
  },
  "admin": {
    "enabled": true
  },
  "rooms": {
    "room1": {
      "name": "Часть 1",
      "subtitle": "Часть 1 экспозиции",
      "panorama": "assets/панорама1.jpg",
      "panoramaRotation": "0 -90 0",
      "exhibits": [
        {
          "id": "ex9_crbw",
          "title": "Паспорт музея",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/Паспорт_музея.jpg",
          "position": "3.35 -0.42 1.25"
        },
        {
          "id": "ex10_crbw",
          "title": "старые вещи1",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/старые_вещи1.jpg",
          "position": "2.04 -1.51 -2.56"
        },
        {
          "id": "ex11_crbw",
          "title": "старые вещи2",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/старые_вещи2.jpg",
          "position": "0.32 -1.72 -3.13"
        },
        {
          "id": "ex12_crbw",
          "title": "старые вещи3",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/старые_вещи3.jpg",
          "position": "-1.63 -1.53 -2.83"
        },
        {
          "id": "ex13_crbw",
          "title": "старые вещи4",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/старые_вещи4.jpg",
          "position": "-2.71 -0.90 -2.20"
        },
        {
          "id": "ex14_crbw",
          "title": "стенд одежда",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/стенд_одежда.jpg",
          "position": "-3.26 -0.47 1.46"
        },
        {
          "id": "ex20_crbw",
          "title": "стол1",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/стол1.jpg",
          "position": "2.59 -1.43 2.06"
        },
        {
          "id": "ex21_crbw",
          "title": "стол2",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/стол2.jpg",
          "position": "1.51 -0.90 3.14"
        },
        {
          "id": "ex25_crbw",
          "title": "ткацкий станок",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/ткацкий_станок.jpg",
          "position": "-2.85 -1.73 -1.36"
        },
        {
          "id": "ex27_crbw",
          "title": "Фонтан Нефти",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/Фонтан_Нефти.jpg",
          "position": "-2.46 -1.27 2.31"
        },
        {
          "id": "ex29_crbw",
          "title": "чайные принадлежности",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/чайные_принадлежности.jpg",
          "position": "-3.18 -1.68 0.00"
        },
        {
          "id": "ex32_crbw",
          "title": "электроника",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/электроника.jpg",
          "position": "-3.58 -0.34 -0.26"
        }
      ],
      "links": [
        {
          "id": "lk1",
          "target": "room2",
          "label": "В зал 2",
          "position": "-0.27 -2.17 4.68"
        }
      ]
    },
    "room2": {
      "name": "Часть 2",
      "subtitle": "Часть 2 экспозиции",
      "panorama": "assets/панорама2.jpg",
      "panoramaRotation": "0 -90 0",
      "exhibits": [
        {
          "id": "ex2_jyvn",
          "title": "Здание ЗАГС",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/Здание_ЗАГС.jpg",
          "position": "0.49 -0.82 -3.37"
        },
        {
          "id": "ex3_k8g3",
          "title": "Книга История школы",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/Книга_История_школы.jpg",
          "position": "1.63 -1.78 2.54"
        },
        {
          "id": "ex4_kd3q",
          "title": "нефтекачка",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/нефтекачка.jpg",
          "position": "1.90 -0.56 -2.88"
        },
        {
          "id": "ex5_ksql",
          "title": "стол3",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/стол3.jpg",
          "position": "-2.07 -1.40 2.45"
        },
        {
          "id": "ex6_kwxi",
          "title": "стол2",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/стол2.jpg",
          "position": "0.33 -1.39 3.20"
        },
        {
          "id": "ex7_l0l6",
          "title": "стол1",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/стол1.jpg",
          "position": "2.53 -1.22 2.08"
        },
        {
          "id": "ex8_ld1r",
          "title": "стол4",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/стол4.jpg",
          "position": "-3.10 -0.98 1.30"
        },
        {
          "id": "ex9_lkio",
          "title": "черная ротонда",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/черная_ротонда.jpg",
          "position": "1.37 -1.41 -2.90"
        },
        {
          "id": "ex10_lrl2",
          "title": "Школа 10",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/Школа_10.jpg",
          "position": "-1.62 -1.55 -2.69"
        },
        {
          "id": "ex11_mo3o",
          "title": "Белая ротонда",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/Белая_ротонда.jpg",
          "position": "-0.49 -1.73 -3.01"
        },
        {
          "id": "ex12_mtz3",
          "title": "Трамплин",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/Трамплин.jpg",
          "position": "-2.45 -1.07 -2.26"
        },
        {
          "id": "ex1_yqx5",
          "title": "Фонтан Нефти",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/Фонтан_Нефти.jpg",
          "position": "2.43 -1.32 -2.14"
        }
      ],
      "links": [
        {
          "id": "lk2",
          "target": "room1",
          "label": "В зал 1",
          "position": "3.58 -1.76 0.20"
        },
        {
          "id": "lk1_lxhd",
          "target": "room3",
          "label": "В «Зал 3»",
          "position": "-3.43 -2.03 -0.37"
        }
      ]
    },
    "room3": {
      "name": "Зал 3",
      "subtitle": "Часть 3 экспозиции",
      "panorama": "assets/панорама3.jpg",
      "panoramaRotation": "0 -90 0",
      "exhibits": [
        {
          "id": "ex1_9gnr",
          "title": "военные вещи",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/военные_вещи.jpg",
          "position": "2.31 -1.55 -1.73"
        },
        {
          "id": "ex2_9gnr",
          "title": "военный полигон",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/военный_полигон.jpg",
          "position": "1.84 -2.58 -1.79"
        },
        {
          "id": "ex3_9gnr",
          "title": "одежда2",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/одежда2.jpg",
          "position": "3.46 -0.94 -0.62"
        },
        {
          "id": "ex5_9gnr",
          "title": "стол5",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/стол5.jpg",
          "position": "-2.84 -1.26 -1.89"
        },
        {
          "id": "ex1_3qcl",
          "title": "стол4",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/стол4.jpg",
          "position": "-3.21 -1.32 0.44"
        },
        {
          "id": "ex2_3t6d",
          "title": "стол3",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/стол3.jpg",
          "position": "-2.70 -0.90 2.04"
        },
        {
          "id": "ex3_479w",
          "title": "стенд1",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/стенд1.jpg",
          "position": "-1.54 -0.59 -3.09"
        },
        {
          "id": "ex4_4ax5",
          "title": "стенд2",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/стенд2.jpg",
          "position": "0.01 -0.61 -3.45"
        },
        {
          "id": "ex5_4dx9",
          "title": "стенд3",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/стенд3.jpg",
          "position": "1.50 -0.47 -3.13"
        },
        {
          "id": "ex6_59e9",
          "title": "Трамплин",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/Трамплин.jpg",
          "position": "2.40 -1.80 1.80"
        },
        {
          "id": "ex7_5d0f",
          "title": "Школа 10",
          "category": "Свободный экспонат",
          "year": "2026",
          "author": "",
          "description": "Описание заполняется в config.js.",
          "fact": "",
          "image": "assets/Школа_10.jpg",
          "position": "1.39 -1.34 2.92"
        }
      ],
      "links": [
        {
          "id": "lk1_a87n",
          "target": "room2",
          "label": "В «Зал 2»",
          "position": "-1.20 -1.92 3.29"
        }
      ]
    }
  }
}






















;

// Делаем конфиг доступным и как window.CONFIG (для отладки в консоли)
window.CONFIG = CONFIG;
