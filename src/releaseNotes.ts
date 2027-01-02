/**
 * What the notch "What's new" card says, per version and per language.
 *
 * The card used to read the published release body, which is written by CI from
 * the commit messages: English only, and it needs the network. A user reading
 * Kiro in Turkish got English notes, and an offline user got nothing. Notes
 * written here follow the interface language, and a language without its own
 * notes falls back to English instead of showing nothing.
 *
 * Keep each line to one short sentence: the card has room for four of them.
 * Add a version's notes when it ships. A version that is missing here keeps the
 * old behaviour (the published release body), so this file is never required.
 */
export const RELEASE_NOTES: Record<string, Record<string, string[]>> = {
  "1.20.54": {
    en: [
      "New themes: Coral Reef and Carbon added (included in Lifetime).",
      "Performance, memory management, and stability improvements.",
    ],
    tr: [
      "Yeni temalar: Mercan Resifi ve Karbon eklendi (Lifetime paketine dahildir).",
      "Performans, bellek yönetimi ve kararlılık iyileştirmeleri.",
    ],
    de: [
      "Neue Designs: Korallenriff und Karbon hinzugefügt (im Lifetime-Paket enthalten).",
      "Verbesserungen bei Leistung, Speicherverwaltung und Stabilität.",
    ],
    es: [
      "Nuevos temas: Arrecife de coral y Carbón añadidos (incluidos en Lifetime).",
      "Mejoras de rendimiento, gestión de memoria y estabilidad.",
    ],
    fr: [
      "Nouveaux thèmes : Récif corallien et Carbone ajoutés (inclus dans Lifetime).",
      "Améliorations des performances, de la mémoire et de la stabilité.",
    ],
    pt: [
      "Novos temas: Recife de coral e Carbono adicionados (incluídos no Lifetime).",
      "Melhorias de desempenho, uso de memória e estabilidade.",
    ],
    ru: [
      "Новые темы: добавлены «Коралловый риф» и «Карбон» (входят в Lifetime).",
      "Улучшения производительности, управления памятью и стабильности.",
    ],
    zh: [
      "新增主题：珊瑚礁与碳黑（已包含在终身版中）。",
      "性能、内存管理与稳定性优化。",
    ],
    ja: [
      "新テーマ：「珊瑚礁」と「カーボン」を追加しました（Lifetime に含まれます）。",
      "パフォーマンス、メモリ管理、安定性を改善しました。",
    ],
    ko: [
      "새 테마: 산호초와 카본이 추가되었습니다 (Lifetime 포함).",
      "성능, 메모리 관리 및 안정성 개선.",
    ],
  },
  "1.20.53": {
    en: [
      "Persistent Clipboard History (Win+V style): saves up to 100 entries (32 KB each) to disk across restarts and protects pinned items from eviction.",
      "FPS Boost overhaul: fixed the game_compat boosting deadlock, added kernel anti-cheat detection, automatic crash-safe Best Performance power mode, WebView suspension during games, and Win 11 DX12/VRR-safe profiles.",
      "Windows 11 fixes: fixed notch theme occlusion, removed DWM corner clipping and 1px ghost borders, added Win 11 shell flyout support, and restored topmost Z-order instantly when Start/Search closes.",
      "60 FPS themes, refined Dock hover wave, smoother live vine opening, and lower RAM footprint with tighter V8 limits and faster idle helper trimming.",
    ],
    tr: [
      "Kalıcı Pano Geçmişi (Win+V gibi): 100 öğe ve 32 KB boyut sınırıyla yeniden başlatmalarda kaybolmaz; sabitlenen öğeler asla silinmez.",
      "FPS Boost yenilemesi: game_compat çakışması giderildi, kernel anti-cheat algılama, çökme korumalı otomatik En İyi Performans güç modu, oyun sırasında WebView askıya alma ve Win 11 DX12/VRR uyumlu profiller eklendi.",
      "Windows 11 düzeltmeleri: çentik tema görünmeme sorunu, DWM köşe kırpma ve 1px kenarlık, Win 11 kabuk açılırları ve Başlat/Arama kapanınca anında üste alma düzeltildi.",
      "60 FPS akıcı temalar, dengeli Dock hover dalga animasyonu, canlı sarmaşık açılışı ve daha düşük RAM tüketimi.",
    ],
    de: [
      "Dauerhafter Zwischenablageverlauf (wie Win+V): speichert bis zu 100 Einträge (je 32 KB) über Neustarts hinweg und schützt angepinnte Einträge.",
      "FPS-Boost-Überarbeitung: game_compat-Blockade behoben, Anti-Cheat-Erkennung, automatischer Best-Performance-Energiemodus, WebView-Pause im Spiel und Win-11-DX12/VRR-Profile.",
      "Windows-11-Korrekturen: Notch-Theme-Occlusion, DWM-Ecken/1px-Rahmen, Win-11-Shell-Flyouts und sofortiges Topmost-Wiederherstellen behoben.",
      "60-FPS-Themes, verfeinerte Dock-Hover-Welle, flüssigere Ranken-Animation und geringerer RAM-Verbrauch.",
    ],
    es: [
      "Historial del portapapeles persistente (estilo Win+V): guarda hasta 100 elementos (32 KB c/u) tras reiniciar y protege los fijados.",
      "Mejora de FPS Boost: corregido el bloqueo con game_compat, detección de anti-cheat, modo Máximo rendimiento automático, suspensión de WebView y perfiles Win 11 DX12/VRR.",
      "Correcciones de Windows 11: oclusión de temas en el notch, esquinas/bordes DWM de 1px, menús de Windows 11 y restauración inmediata al frente.",
      "Temas a 60 FPS, ola de hover en el Dock más suave, animación de enredadera en vivo y menor consumo de RAM.",
    ],
    fr: [
      "Historique du presse-papiers persistant (style Win+V) : jusqu'à 100 éléments (32 Ko) conservés au redémarrage avec protection des épinglés.",
      "Refonte FPS Boost : blocage game_compat corrigé, détection anti-cheat, mode Hautes performances automatique, suspension WebView en jeu et profils Win 11 DX12/VRR.",
      "Corrections Windows 11 : occlusion des thèmes du notch, coins/bordures DWM 1px, volets Windows 11 et remise au premier plan instantanée.",
      "Thèmes à 60 FPS, vague de survol du Dock affinée, animation de liane fluide et consommation RAM réduite.",
    ],
    pt: [
      "Histórico persistente da área de transferência (estilo Win+V): até 100 itens (32 KB) salvos após reiniciar com proteção para fixados.",
      "Reformulação do FPS Boost: bloqueio game_compat corrigido, detecção anti-cheat, modo Melhor Desempenho automático, suspensão de WebView e perfis Win 11 DX12/VRR.",
      "Correções do Windows 11: oclusão de temas no notch, cantos/bordas DWM de 1px, painéis Win 11 e restauração imediata no topo.",
      "Temas a 60 FPS, onda de hover do Dock refinada, animação de vinha fluida e menor uso de RAM.",
    ],
    ru: [
      "Постоянная история буфера обмена (как Win+V): до 100 записей (по 32 КБ) сохраняются после перезапуска, закреплённые не удаляются.",
      "Обновление FPS Boost: исправлена блокировка game_compat, определение античита, авторежим Максимальной производительности, приостановка WebView и профили Win 11 DX12/VRR.",
      "Исправления Windows 11: перекрытие тем выреза, углы/рамка DWM 1px, меню оболочки Win 11 и мгновенный возврат поверх окон.",
      "Темы 60 FPS, плавная волна при наведении в Dock, живая анимация лозы и сниженное потребление ОЗУ.",
    ],
    zh: [
      "持久化剪贴板历史（类似 Win+V）：最多保存 100 条记录（每条 32 KB），重启后不丢失，固定项不会被清除。",
      "FPS Boost 全面升级：修复 game_compat 阻塞、新增内核反作弊检测、自动切换最佳性能电源模式、游戏中挂起 WebView 及 Win 11 DX12/VRR 安全配置。",
      "Windows 11 修复：修复刘海主题遮挡、DWM 圆角裁剪与 1px 边框、Win 11 系统菜单兼容以及关闭开始/搜索后立即置顶。",
      "60 FPS 流畅主题、优化的 Dock 悬停波浪动画、更顺滑的藤蔓展开效果及更低的内存占用。",
    ],
    ja: [
      "永続クリップボード履歴（Win+V 風）：最大 100 件（各 32 KB）を再起動後も保持し、ピン留め項目を削除から保護。",
      "FPS Boost 強化：game_compat の競合修正、カーネルアンチチート検出、自動ベストパフォーマンス電源モード、ゲーム中の WebView 停止、Win 11 DX12/VRR 対応。",
      "Windows 11 修正：ノッチテーマの非表示バグ、DWM の角丸クリップ/1px 枠線、Win 11 シェルフライアウト対応、即時最前面復帰。",
      "60 FPS テーマ、洗練された Dock ホバーウェーブ、滑らかなツタ演出、RAM 使用量の削減。",
    ],
    ko: [
      "영구 클립보드 기록(Win+V 스타일): 최대 100개 항목(각 32 KB)을 재시작 후에도 저장하며 고정 항목은 삭제되지 않습니다.",
      "FPS Boost 개편: game_compat 충돌 수정, 커널 안티치트 감지, 자동 최고 성능 전원 모드, 게임 중 WebView 일시 중지 및 Win 11 DX12/VRR 프로필 지원.",
      "Windows 11 수정: 노치 테마 가림 오류, DWM 모서리/1px 테두리 제거, Win 11 셸 플라이아웃 지원 및 즉시 최상위 복원.",
      "60 FPS 테마, 개선된 Dock 호버 웨이브, 부드러운 덩굴 애니메이션 및 메모리 사용량 절감.",
    ],
  },
  "1.20.52": {
    en: [
      "Persistent Clipboard History (Win+V style): saves up to 100 entries (32 KB each) to disk across restarts and protects pinned items from eviction.",
      "FPS Boost overhaul: fixed the game_compat boosting deadlock, added kernel anti-cheat detection, automatic crash-safe Best Performance power mode, WebView suspension during games, and Win 11 DX12/VRR-safe profiles.",
      "Windows 11 fixes: fixed notch theme occlusion, removed DWM corner clipping and 1px ghost borders, added Win 11 shell flyout support, and restored topmost Z-order instantly when Start/Search closes.",
      "60 FPS themes, refined Dock hover wave, smoother live vine opening, and lower RAM footprint with tighter V8 limits and faster idle helper trimming.",
    ],
    tr: [
      "Kalıcı Pano Geçmişi (Win+V gibi): 100 öğe ve 32 KB boyut sınırıyla yeniden başlatmalarda kaybolmaz; sabitlenen öğeler asla silinmez.",
      "FPS Boost yenilemesi: game_compat çakışması giderildi, kernel anti-cheat algılama, çökme korumalı otomatik En İyi Performans güç modu, oyun sırasında WebView askıya alma ve Win 11 DX12/VRR uyumlu profiller eklendi.",
      "Windows 11 düzeltmeleri: çentik tema görünmeme sorunu, DWM köşe kırpma ve 1px kenarlık, Win 11 kabuk açılırları ve Başlat/Arama kapanınca anında üste alma düzeltildi.",
      "60 FPS akıcı temalar, dengeli Dock hover dalga animasyonu, canlı sarmaşık açılışı ve daha düşük RAM tüketimi.",
    ],
    de: [
      "Dauerhafter Zwischenablageverlauf (wie Win+V): speichert bis zu 100 Einträge (je 32 KB) über Neustarts hinweg und schützt angepinnte Einträge.",
      "FPS-Boost-Überarbeitung: game_compat-Blockade behoben, Anti-Cheat-Erkennung, automatischer Best-Performance-Energiemodus, WebView-Pause im Spiel und Win-11-DX12/VRR-Profile.",
      "Windows-11-Korrekturen: Notch-Theme-Occlusion, DWM-Ecken/1px-Rahmen, Win-11-Shell-Flyouts und sofortiges Topmost-Wiederherstellen behoben.",
      "60-FPS-Themes, verfeinerte Dock-Hover-Welle, flüssigere Ranken-Animation und geringerer RAM-Verbrauch.",
    ],
    es: [
      "Historial del portapapeles persistente (estilo Win+V): guarda hasta 100 elementos (32 KB c/u) tras reiniciar y protege los fijados.",
      "Mejora de FPS Boost: corregido el bloqueo con game_compat, detección de anti-cheat, modo Máximo rendimiento automático, suspensión de WebView y perfiles Win 11 DX12/VRR.",
      "Correcciones de Windows 11: oclusión de temas en el notch, esquinas/bordes DWM de 1px, menús de Windows 11 y restauración inmediata al frente.",
      "Temas a 60 FPS, ola de hover en el Dock más suave, animación de enredadera en vivo y menor consumo de RAM.",
    ],
    fr: [
      "Historique du presse-papiers persistant (style Win+V) : jusqu'à 100 éléments (32 Ko) conservés au redémarrage avec protection des épinglés.",
      "Refonte FPS Boost : blocage game_compat corrigé, détection anti-cheat, mode Hautes performances automatique, suspension WebView en jeu et profils Win 11 DX12/VRR.",
      "Corrections Windows 11 : occlusion des thèmes du notch, coins/bordures DWM 1px, volets Windows 11 et remise au premier plan instantanée.",
      "Thèmes à 60 FPS, vague de survol du Dock affinée, animation de liane fluide et consommation RAM réduite.",
    ],
    pt: [
      "Histórico persistente da área de transferência (estilo Win+V): até 100 itens (32 KB) salvos após reiniciar com proteção para fixados.",
      "Reformulação do FPS Boost: bloqueio game_compat corrigido, detecção anti-cheat, modo Melhor Desempenho automático, suspensão de WebView e perfis Win 11 DX12/VRR.",
      "Correções do Windows 11: oclusão de temas no notch, cantos/bordas DWM de 1px, painéis Win 11 e restauração imediata no topo.",
      "Temas a 60 FPS, onda de hover do Dock refinada, animação de vinha fluida e menor uso de RAM.",
    ],
    ru: [
      "Постоянная история буфера обмена (как Win+V): до 100 записей (по 32 КБ) сохраняются после перезапуска, закреплённые не удаляются.",
      "Обновление FPS Boost: исправлена блокировка game_compat, определение античита, авторежим Максимальной производительности, приостановка WebView и профили Win 11 DX12/VRR.",
      "Исправления Windows 11: перекрытие тем выреза, углы/рамка DWM 1px, меню оболочки Win 11 и мгновенный возврат поверх окон.",
      "Темы 60 FPS, плавная волна при наведении в Dock, живая анимация лозы и сниженное потребление ОЗУ.",
    ],
    zh: [
      "持久化剪贴板历史（类似 Win+V）：最多保存 100 条记录（每条 32 KB），重启后不丢失，固定项不会被清除。",
      "FPS Boost 全面升级：修复 game_compat 阻塞、新增内核反作弊检测、自动切换最佳性能电源模式、游戏中挂起 WebView 及 Win 11 DX12/VRR 安全配置。",
      "Windows 11 修复：修复刘海主题遮挡、DWM 圆角裁剪与 1px 边框、Win 11 系统菜单兼容以及关闭开始/搜索后立即置顶。",
      "60 FPS 流畅主题、优化的 Dock 悬停波浪动画、更顺滑的藤蔓展开效果及更低的内存占用。",
    ],
    ja: [
      "永続クリップボード履歴（Win+V 風）：最大 100 件（各 32 KB）を再起動後も保持し、ピン留め項目を削除から保護。",
      "FPS Boost 強化：game_compat の競合修正、カーネルアンチチート検出、自動ベストパフォーマンス電源モード、ゲーム中の WebView 停止、Win 11 DX12/VRR 対応。",
      "Windows 11 修正：ノッチテーマの非表示バグ、DWM の角丸クリップ/1px 枠線、Win 11 シェルフライアウト対応、即時最前面復帰。",
      "60 FPS テーマ、洗練された Dock ホバーウェーブ、滑らかなツタ演出、RAM 使用量の削減。",
    ],
    ko: [
      "영구 클립보드 기록(Win+V 스타일): 최대 100개 항목(각 32 KB)을 재시작 후에도 저장하며 고정 항목은 삭제되지 않습니다.",
      "FPS Boost 개편: game_compat 충돌 수정, 커널 안티치트 감지, 자동 최고 성능 전원 모드, 게임 중 WebView 일시 중지 및 Win 11 DX12/VRR 프로필 지원.",
      "Windows 11 수정: 노치 테마 가림 오류, DWM 모서리/1px 테두리 제거, Win 11 셸 플라이아웃 지원 및 즉시 최상위 복원.",
      "60 FPS 테마, 개선된 Dock 호버 웨이브, 부드러운 덩굴 애니메이션 및 메모리 사용량 절감.",
    ],
  },
  "1.20.51": {
    en: [
      "Desktop Audio Mixer widget (replaces J.A.R.V.I.S. pill in Widgets header): per-app volume sliders, one-click mute all/restore, and instant headset/speaker output switching.",
      "Lifetime Smart Audio Scenes inside Audio Mixer: Game, Focus, Music, and saveable Custom presets.",
      "8 more complete UI languages: German, Spanish, French, Portuguese, Russian, Simplified Chinese, Japanese, and Korean (10 full languages total alongside English and Turkish).",
      "Dock pinning, Settings & notch order fixes: fixed Add App popup click-through/auto-dismiss, added Browse (.exe/.lnk/.url) and drag-to-pin, Steam & shared-launcher fixes, Shelf before J.A.R.V.I.S. (now last), and Settings input paste/search/sync fixes.",
    ],
    tr: [
      "Masaüstü Ses Mikseri widget'ı (Widget başlığındaki J.A.R.V.I.S. rozetinin yerine): uygulama bazlı ses sürgüleri, tek tıkla tümünü sustur/geri al ve kulaklık/hoparlör çıkış değiştirme.",
      "Lifetime Akıllı Ses Sahneleri: Ses Mikseri içinde Oyun, Odak, Müzik ve kaydedilebilir Özel profil desteği.",
      "8 yeni tam dil desteği: Almanca, İspanyolca, Fransızca, Portekizce, Rusça, Basitleştirilmiş Çince, Japonca ve Korece (İngilizce ve Türkçe ile toplam 10 tam dil).",
      "Dock sabitleme, Ayarlar ve çentik sırası düzeltmeleri: Uygulama Ekle popup tıklama/kapanma hatası, Dosyadan Seç (.exe/.lnk/.url) ve sürükle-sabitle, Steam/ortak launcher düzeltmeleri, Raf'ın J.A.R.V.I.S.'ten önce gelmesi ve Ayarlar yapıştır/arama/senkron düzeltmeleri.",
    ],
    de: [
      "Desktop-Audiomixer-Widget (ersetzt das J.A.R.V.I.S.-Badge im Widget-Header): Lautstärkeregler pro App, Alle stumm/wiederherstellen und sofortiger Ausgabegerätewechsel.",
      "Lifetime Smart-Audioszenen im Audiomixer: Spiel, Fokus, Musik und speicherbares eigenes Profil.",
      "8 weitere vollständige Sprachen: Deutsch, Spanisch, Französisch, Portugiesisch, Russisch, Chinesisch, Japanisch und Koreanisch (insgesamt 10 vollständige Sprachen).",
      "Dock-, Einstellungs- und Notch-Korrekturen: App-hinzufügen-Popup behoben, Durchsuchen & Drag-to-Pin, Steam- und Launcher-Fixes, Ablage vor J.A.R.V.I.S. (zuletzt) sowie Einfügen/Suche/Sync in Einstellungen.",
    ],
    es: [
      "Widget Mezclador de audio de escritorio (reemplaza la insignia J.A.R.V.I.S.): volumen por app, silenciar/restaurar todo y cambio rápido entre auriculares y altavoces.",
      "Escenas de audio inteligentes Lifetime en el mezclador: Juego, Enfoque, Música y perfil personalizado guardable.",
      "8 nuevos idiomas completos: alemán, español, francés, portugués, ruso, chino simplificado, japonés y coreano (10 idiomas completos en total).",
      "Correcciones de Dock, Ajustes y muesca: clic/cierre del menú Añadir app, Examinar y arrastrar para fijar, Steam y lanzadores compartidos, Estante antes de J.A.R.V.I.S. (último) y mejoras de pegar/búsqueda/sincronización.",
    ],
    fr: [
      "Widget Mixeur audio bureau (remplace le badge J.A.R.V.I.S.) : volume par application, tout couper/restaurer et changement instantané casque/haut-parleurs.",
      "Scènes audio intelligentes Lifetime dans le mixeur : Jeu, Focus, Musique et préréglage personnalisé enregistrable.",
      "8 nouvelles langues complètes : allemand, espagnol, français, portugais, russe, chinois simplifié, japonais et coréen (10 langues complètes au total).",
      "Corrections Dock, Paramètres et encoche : fenêtre Ajouter une app corrigée, Parcourir et glisser-épingler, Steam/lanceurs partagés, Étagère avant J.A.R.V.I.S. (en dernier) et coller/recherche/sync.",
    ],
    pt: [
      "Widget Mixer de Áudio na área de trabalho (substitui o selo J.A.R.V.I.S.): volume por app, silenciar/restaurar tudo e troca rápida de fone/alto-falante.",
      "Cenas de áudio inteligentes Lifetime no mixer: Jogo, Foco, Música e perfil personalizado salvável.",
      "8 novos idiomas completos: alemão, espanhol, francês, português, russo, chinês simplificado, japonês e coreano (10 idiomas completos no total).",
      "Correções de Dock, Configurações e entalhe: clique/fechamento em Adicionar app, Procurar e arrastar para fixar, Steam e launchers compartilhados, Prateleira antes de J.A.R.V.I.S. (por último) e colar/busca/sincronização.",
    ],
    ru: [
      "Виджет «Микшер звука» на рабочем столе (вместо значка J.A.R.V.I.S.): громкость для каждого приложения, выключение/возврат всего звука и переключение наушников/динамиков.",
      "Умные аудиосцены Lifetime в микшере: Игра, Фокус, Музыка и сохраняемый пользовательский профиль.",
      "8 новых полных языков: немецкий, испанский, французский, португальский, русский, китайский, японский и корейский (всего 10 полных языков).",
      "Исправления Dock, Настроек и выреза: исправлено окно добавления приложений, выбор файла и перетаскивание для закрепления, Steam/общие лаунчеры, Полка перед J.A.R.V.I.S. (последним) и вставка/поиск/синхронизация.",
    ],
    zh: [
      "桌面音频混音器小组件（替代小组件标题栏中的 J.A.R.V.I.S. 徽章）：按应用调节音量、一键静音/恢复以及快速切换耳机/扬声器。",
      "Lifetime 智能音频场景：混音器内置「游戏」「专注」「音乐」及可保存的「自定义」预设。",
      "新增 8 种完整界面语言：德语、西班牙语、法语、葡萄牙语、俄语、简体中文、日语和韩语（共 10 种完整语言）。",
      "Dock、设置与灵动岛修复：修复「添加应用」弹窗点击穿透/秒关，新增浏览和拖放固定，修复 Steam 与共享启动器冲突，架子/PDF 移至 J.A.R.V.I.S. 之前（最后），并改进设置粘贴/搜索/同步。",
    ],
    ja: [
      "デスクトップオーディオミキサーウィジェット（ヘッダーの J.A.R.V.I.S. バッジを置換）：アプリ別音量、一括ミュート/復元、ヘッドホン/スピーカー即時切替。",
      "Lifetime スマートオーディオシーン：ゲーム・集中・音楽・保存可能なカスタムプリセットを内蔵。",
      "8言語を完全対応化：ドイツ語・スペイン語・フランス語・ポルトガル語・ロシア語・簡体字中国語・日本語・韓国語（合計10言語）。",
      "Dock・設定・ノッチの修正：アプリ追加ポップアップのクリック/終了不具合、参照とドラッグ固定、Steam/共有ランチャー対応、シェルフを J.A.R.V.I.S.（最後）の前へ配置、設定の貼り付け/検索/同期を改善。",
    ],
    ko: [
      "데스크톱 오디오 믹서 위젯(위젯 헤더의 J.A.R.V.I.S. 배지 대체): 앱별 볼륨 조절, 전체 음소거/복원, 헤드셋/스피커 즉시 전환.",
      "Lifetime 스마트 오디오 씬: 게임, 집중, 음악 및 저장 가능한 사용자 지정 프리셋 지원.",
      "8개 언어 완전 번역 추가: 독일어, 스페인어, 프랑스어, 포르투갈어, 러시아어, 중국어 간체, 일본어, 한국어 (총 10개 완전 지원 언어).",
      "Dock, 설정 및 노치 수정: 앱 추가 팝업 클릭/닫힘 오류 수정, 파일 찾아보기 및 드래그 고정, Steam/공유 런처 개선, 선반을 J.A.R.V.I.S.(마지막) 앞으로 배치, 설정 붙여넣기/검색/동기화 개선.",
    ],
  },
  "1.20.49": {
    en: [
      "Fullscreen auto-hide in Fixed mode: notch, dock and rounded screen corners now step aside automatically for YouTube and any fullscreen app, even when Fixed mode is selected.",
      "Store cleanup: removed the Free Themes section from Store (free themes including Starlight Nocturne stay available in Appearance) and fixed the sticky header overlapping scrolled cards.",
      "Linux build fix: gated Windows-only lyrics restore helpers and scoped rustfft to Windows so AppImage and Linux CI build cleanly.",
      "Global discoverability: added robots.txt, sitemap.xml and llms.txt to help search engines and AI assistants index Kiro accurately.",
    ],
    tr: [
      "Sabit modda tam ekran gizleme: YouTube dahil herhangi bir tam ekran uygulamada çentik, dock ve yuvarlatılmış ekran köşeleri artık Sabit modda bile otomatik gizleniyor.",
      "Mağaza temizliği: Ücretsiz Temalar bölümü Mağaza'dan kaldırıldı (Gece Yıldızı dahil tüm ücretsiz temalar Görünüm sekmesinde) ve kaydırırken kartların üstüne binen başlık sorunu giderildi.",
      "Linux derleme düzeltmesi: yalnızca Windows'a özel söz geri yükleme yardımcıları ve rustfft bağımlılığı ayrıştırıldı; AppImage ve Linux CI temiz derleniyor.",
      "Global keşfedilebilirlik: arama motorları ve yapay zekâ asistanlarının Kiro'yu doğru indekslemesi için robots.txt, sitemap.xml ve llms.txt eklendi.",
    ],
  },
  "1.20.48": {
    en: [
      "New free theme Starlight Nocturne (with companion wolf pet) + Free Themes section in Store & Appearance, plus new Obsidian Noir VIP surface style.",
      "Kiro Atmosphere: 4-channel procedural focus soundscape studio (Rain, Focus, Fireplace, Ocean) in the Wellbeing hub with Pomodoro auto-play.",
      "J.A.R.V.I.S. (Beta) polish: voice personas (Andrew/Brian/Ava/Classic), fixed TTS audio playback & faster Edge Neural timeouts, cleaner non-overlapping HUD header, Space push-to-talk, and theme/style/soundscape/shelf actions.",
      "AI, Shelf, Widgets & Theme fixes: Grok (xAI) & Perplexity AI providers, multi-turn AI memory, PDF & Shelf tab in Control Center, 3-mode widget looks with crisp shadowless corners, and smoother theme open/close transitions.",
    ],
    tr: [
      "Yeni ücretsiz Gece Yıldızı teması (kurt yoldaş petiyle) ve Mağaza/Görünüm'de Ücretsiz Temalar bölümü, ayrıca yeni Kara Obsidyen VIP yüzey stili.",
      "Kiro Atmosfer: Yağmur, Odak, Şömine ve Okyanus kanallarıyla 4 kanallı odak ses stüdyosu ve Pomodoro otomatik oynatma.",
      "J.A.R.V.I.S. (Beta) iyileştirmeleri: ses karakterleri (Andrew/Brian/Ava/Classic), TTS ses çalma ve zaman aşımı düzeltmesi, taşmayan üst çubuk, Space ile konuşma ve tema/stil/atmosfer/raf komutları.",
      "AI, Raf, Widget ve Tema düzeltmeleri: Grok (xAI) ve Perplexity desteği, çok turlu AI hafızası, Kontrol Merkezi 5. sayfada PDF & Raf, 3 görünümlü ve kesik gölgesiz masaüstü widget'ları, tema köşe/açılış-kapanış düzeltmeleri.",
    ],
  },
  "1.20.47": {
    en: [
      "J.A.R.V.I.S. (Beta) voice & bilingual upgrade: whisper.cpp small-q5_1 automatic TR/EN detection with DSP audio cleanup (high-pass, silence trim, anti-aliased resampling, adaptive VAD) and cleaner natural neural voices (AhmetNeural TR / OliverNeural EN).",
      "OpenJarvis-grade J.A.R.V.I.S. tools: multi-turn conversation memory, automatic local Ollama fallback, close_app (protected OS process list), open_folder, quick Notepad note creation, and chained multi-commands.",
      "Fullscreen Animated Lyrics (free): fixed dock/notch hiding cleanly without triggering the Windows taskbar watchdog, added vivid blurred song/theme-adaptive color orbs (Auto / Song / Theme toggle), and added bold animated top-left + editorial choreography.",
      "Performance & polish: zero idle overhead, draggable windowed mode with glass frame, and unified GPU transform/opacity animations.",
    ],
    tr: [
      "J.A.R.V.I.S. (Beta) ses ve çift dil yükseltmesi: whisper.cpp small-q5_1 otomatik TR/EN algılama, DSP ses temizleme (high-pass, sessizlik kırpma, anti-aliased örnekleme, adaptif VAD) ve daha doğal nöral sesler (AhmetNeural TR / OliverNeural EN).",
      "OpenJarvis seviyesinde J.A.R.V.I.S. araçları: çok turlu sohbet hafızası, otomatik yerel Ollama desteği, güvenli uygulama kapatma, klasör açma, hızlı not alma ve zincirleme çoklu komutlar.",
      "Tam Ekran Animasyonlu Şarkı Sözleri (ücretsiz): dock/çentik gizlenirken Windows görev çubuğunun geri gelmesi (çift dock) giderildi; şarkı/tema uyumlu canlı blurlu renk küreleri (Oto / Şarkı / Tema) ve sol üstten büyük animasyonlu Edit koreografisi eklendi.",
      "Performans ve iyileştirmeler: sıfır boşta tüketim, sürüklenebilir pencere modu ve tamamen GPU uyumlu animasyonlar.",
    ],
  },
  "1.20.46": {
    en: [
      "J.A.R.V.I.S. (Beta): zero-idle voice & text assistant on the 4th Control Center page — opens Windows apps & shortcuts, controls system settings, local whisper.cpp voice input, neural speech and live stats. 1 hour/day free trial; unlimited with Lifetime.",
      "Fullscreen Animated Lyrics (free): enlarged notch lyrics plus a one-click fullscreen window with Edit (default), Cinematic and Flow modes, adaptive album-art backdrop and live ±0.25s sync.",
      "Notepad screenshot paste: Ctrl+V clipboard paste and drag-and-drop images with compact JPEG compression for opaque screenshots and instant save flushing.",
      "Polish & fixes: same compact notch size on J.A.R.V.I.S., cleaner neural voice cadence, no horizontal scrollbars, and updated Store Lifetime perks.",
    ],
    tr: [
      "J.A.R.V.I.S. (Beta): Kontrol Merkezi 4. sayfasında sıfır boşta tüketimli sesli ve yazılı asistan — Windows uygulama/kısayol açma, sistem kontrolü, yerel whisper.cpp ses tanıma, doğal nöral ses ve canlı durum raporu. Günlük 1 saat ücretsiz; Lifetime ile sınırsız.",
      "Tam Ekran Animasyonlu Şarkı Sözleri (ücretsiz): biraz daha geniş çentik söz kutusu ve Edit (varsayılan), Sinematik ve Akan modlu tam ekran pencere, albüm kapağına uyumlu arka plan ve canlı ±0.25sn senkron.",
      "Not Defteri ekran görüntüsü yapıştırma: Ctrl+V ve sürükle-bırak görsel ekleme, opak ekran görüntülerini JPEG olarak sıkıştırma ve anında kayıt güvencesi.",
      "İyileştirmeler: J.A.R.V.I.S. sayfasında çentik boyutu sabitlendi, yatay kaydırma çubuğu kaldırıldı, ses tonu iyileştirildi ve Mağaza Lifetime avantajları güncellendi.",
    ],
  },
  "1.20.45": {
    en: [
      "Christmas Sale: Kiro Themes Lifetime is ₺199 (was ₺215, ends Jan 1) — includes all premium themes, pets, Drop Cloud and Kiro Remote.",
      "New Obsidian style: deep smoked-dark glass style for the notch, dock, side overlays and widgets (Settings > Appearance > Style).",
      "Kiro Drop download fix: fixed Windows 11 Wi-Fi and Cloud download failures on phone; added direct streaming downloads, RFC 6266 UTF-8 filenames, Range/HEAD support and KV retry.",
      "General bug fixes: VPN/hotspot LAN IP detection, browser favicon lockout fix, Cloud rate-limit/race improvements and notch stability fixes.",
    ],
    tr: [
      "Christmas İndirimi: Kiro Themes Lifetime ₺215 yerine ₺199 (1 Ocak'a kadar) — tüm premium temalar, petler, Drop Cloud ve Kiro Remote dahil.",
      "Yeni Obsidyen teması/stili: çentik, dock, yan çubuklar ve widget'lar için koyu füme cam stil (Ayarlar → Görünüm → Stil).",
      "Kiro Drop dosya indirme düzeltmesi: Windows 11'de Wi-Fi ve Bulut aktarımlarında telefondan İndir'e basınca oluşan hata giderildi; büyük dosyalar artık doğrudan akışla, Türkçe dosya adları ve Range/HEAD desteğiyle sorunsuz iniyor.",
      "Genel hata düzeltmeleri: VPN/hotspot LAN IP tespiti, tarayıcı favicon engellemesi, Bulut KV eşzamanlılık/limit iyileştirmeleri ve çentik kararlılık düzeltmeleri.",
    ],
  },
  "1.20.44": {
    en: [
      "Obsidian style: new deep smoked-dark style for the notch, dock, overlays and widgets (Settings > Appearance > Style).",
      "Christmas Sale: Kiro Themes Lifetime is ₺199 (was ₺215, ends Jan 1) — includes all premium themes, pets, Drop Cloud and Kiro Remote.",
      "Side volume & brightness HUD fixes: fixed clicks passing through after show, added drag lock and hysteresis, and made keyboard-triggered cards clickable.",
      "Notch & dock stability: fixed both surfaces blanking or hiding together on desktop clicks and maximized frameless windows.",
    ],
    tr: [
      "Yeni Obsidyen stili: çentik, dock, yan çubuklar ve widget'lar için koyu füme cam stil (Ayarlar → Görünüm → Stil).",
      "Christmas İndirimi: Kiro Themes Lifetime ₺215 yerine ₺199 (1 Ocak'a kadar) — tüm premium temalar, petler, Drop Cloud ve Kiro Remote dahil.",
      "Yan ses ve parlaklık çentiği düzeltmesi: tıklamaların arkaya geçmesi, sürüklerken kopması ve klavyeyle açılan kartlara tıklanamama sorunları giderildi.",
      "Çentik + dock kararlılığı: masaüstü tıklamalarında ve çerçevesiz büyütülmüş pencerelerde ikisinin birden kapanma/silinme sorunu giderildi.",
    ],
  },
  "1.20.43": {
    en: [
      "Clean native uninstaller: replaced hidden PowerShell, RunOnce and taskkill loops with a graceful Win32 shutdown event (KiroShutdown) and direct file cleanup — faster uninstall, no CPU spikes, fewer AV false positives.",
      "Safer uninstall registration: Kiro no longer copies Kiro-Setup.exe (embedded payload) or kiro.exe to uninstall.exe or scans the binary on startup; Windows now runs kiro.exe --uninstall directly.",
      "Rounded Screen Corners fix: fixed the top notch collapsing immediately when moving the cursor down into an opening panel (atomic resize, preserved resting hitbox, extended hover/expansion grace).",
      "Complete autostart cleanup: uninstalling now clears both Kiro and kiro entries from Run and StartupApproved\\Run.",
    ],
    tr: [
      "Temiz yerel kaldırıcı: gizli PowerShell, RunOnce ve taskkill döngüleri kaldırıldı; yerine KiroShutdown Win32 olayı ve doğrudan dosya temizliği geldi — daha hızlı kaldırma, CPU sıçraması yok, daha az antivirüs yanlış pozitifi.",
      "Güvenli kaldırma kaydı: Kiro artık Kiro-Setup.exe veya kiro.exe'yi uninstall.exe olarak kopyalamıyor ve açılışta binary taramıyor; Windows doğrudan kiro.exe --uninstall çalıştırıyor.",
      "Yuvarlatılmış ekran köşeleri düzeltmesi: ayar açıkken mouse aşağı indirilince üst çentiğin anında kapanma sorunu giderildi (atomik boyutlandırma, korunan hitbox ve genişletilmiş hover payı).",
      "Tam başlangıç temizliği: kaldırma sırasında Run ve StartupApproved\\Run altındaki hem Kiro hem kiro kayıtları temizleniyor.",
    ],
  },
  "1.20.42": {
    en: [
      "Christmas Sale: Kiro Themes Lifetime is ₺199 (was ₺215, ends Jan 1) — includes all premium themes, pets, Drop Cloud and Kiro Remote from any network.",
      "Kiro Remote (Phone Controller): new Remote tab on the Kiro Drop QR page — free on same Wi-Fi, E2EE from any network with Lifetime; secured by one-time QR key and PC approval.",
      "Pet polish: removed hover text popups and upgraded notch, dock, and desktop pet motion with smoother inertia, squash-and-stretch, and jumping arcs.",
      "Optimizations and fixes: adaptive Drop/Remote polling, lower idle overhead, and notch What's New card fixes.",
    ],
    tr: [
      "Christmas İndirimi: Kiro Themes Lifetime ₺215 yerine ₺199 (1 Ocak'a kadar) — tüm premium temalar, petler, Drop Cloud ve her ağdan Kiro Remote dahil.",
      "Kiro Remote (Telefon Kumandası): Kiro Drop QR sayfasına Kumanda sekmesi eklendi — aynı Wi-Fi'de ücretsiz, Lifetime ile her ağdan şifreli medya/ses/parlaklık/slayt kontrolü; tek kullanımlık QR ve PC onayıyla güvenli.",
      "Pet iyileştirmeleri: üzerine gelince çıkan metin baloncukları kaldırıldı; çentik, dock ve masaüstü pet hareketleri yumuşak ivme, esneme ve zıplama yaylarıyla geliştirildi.",
      "Performans ve hata düzeltmeleri: Kiro Drop/Remote adaptif tarama, bellek/CPU optimizasyonu ve çentik güncelleme kartı iyileştirildi.",
    ],
  },
  "1.20.41": {
    en: [
      "Christmas Sale: Kiro Themes Lifetime is ₺199 (was ₺215, ends Jan 1) — includes all premium themes, pets, Drop Cloud and Kiro Remote from any network.",
      "Kiro Remote (Phone Controller): new Remote tab on the Kiro Drop QR page — free on same Wi-Fi, E2EE from any network with Lifetime; secured by one-time QR key and PC approval.",
      "Pet polish: removed hover text popups and upgraded notch, dock, and desktop pet motion with smoother inertia, squash-and-stretch, and jumping arcs.",
      "Optimizations and fixes: adaptive Drop/Remote polling, lower idle overhead, and notch What's New card fixes.",
    ],
    tr: [
      "Christmas İndirimi: Kiro Themes Lifetime ₺215 yerine ₺199 (1 Ocak'a kadar) — tüm premium temalar, petler, Drop Cloud ve her ağdan Kiro Remote dahil.",
      "Kiro Remote (Telefon Kumandası): Kiro Drop QR sayfasına Kumanda sekmesi eklendi — aynı Wi-Fi'de ücretsiz, Lifetime ile her ağdan şifreli medya/ses/parlaklık/slayt kontrolü; tek kullanımlık QR ve PC onayıyla güvenli.",
      "Pet iyileştirmeleri: üzerine gelince çıkan metin baloncukları kaldırıldı; çentik, dock ve masaüstü pet hareketleri yumuşak ivme, esneme ve zıplama yaylarıyla geliştirildi.",
      "Performans ve hata düzeltmeleri: Kiro Drop/Remote adaptif tarama, bellek/CPU optimizasyonu ve çentik güncelleme kartı iyileştirildi.",
    ],
  },
  "1.20.40": {
    en: [
      "Kiro Drop (QR phone transfer): send and receive files or text between PC and phone over free local Wi-Fi, plus Lifetime Cloud E2EE rooms with Live Universal Clipboard.",
      "Maestro (Arc & Mind) theme: new premium Malibu workshop and mind-palace theme with atelier frame geometry, pocket watch pendulum, audio-reactive glow and pet quotes.",
      "Laptop battery optimization: automatically lowers background polling, tightens idle freeze and caps ambient FPS/DPR when running on battery or Energy Saver.",
      "Hardened license storage with Windows DPAPI encryption, pack server allowlist checks and safe shelf file opening.",
    ],
    tr: [
      "Kiro Drop (QR telefon aktarımı): ücretsiz yerel Wi-Fi üzerinden PC ile telefon arasında dosya ve metin gönderip alın; Lifetime ile şifreli bulut odaları ve Canlı Evrensel Pano kullanın.",
      "Maestro (Arc & Zihin) teması: atölye çerçevesi, sallanan cep saati, ritme duyarlı ışık ve özel pet sözleriyle yeni premium tema eklendi.",
      "Laptop pil optimizasyonu: pilde veya pil tasarrufundayken arka plan taramaları, uyku eşiği ve animasyon FPS/DPR değerleri otomatik dengeleniyor.",
      "Lisans yedekleme Windows DPAPI ile şifrelendi, paket sunucu doğrulaması ve raf dosya açma güvenliği güçlendirildi.",
    ],
  },
  "1.20.39": {
    en: [
      "Notch and dock performance: garland twinkles and pet animations no longer recalculate the page every frame; idle CPU and GPU use drops by more than half.",
      "Multi-monitor: dock and notch modes, fullscreen detection and hover behaviour now follow each monitor separately.",
      "Fixed the dock and notch flickering over fullscreen games, and the dock reopening as already hovered after being hidden.",
    ],
    tr: [
      "Çentik ve dock performansı: süs parıltıları ve evcil hayvan animasyonları artık her karede sayfayı yeniden hesaplamıyor; boştaki CPU ve GPU kullanımı yarıdan fazla azaldı.",
      "Çoklu monitör: dock ve çentik modları, tam ekran algılama ve üzerine gelme davranışı artık her ekran için ayrı çalışıyor.",
      "Tam ekran oyunların üzerinde dock ve çentiğin titreşmesi ve gizlendikten sonra dock'un kendiliğinden açılması düzeltildi.",
    ],
  },
  "1.20.38": {
    en: [
      "Bug fixes.",
      "Preparation for upcoming versions.",
    ],
    tr: [
      "Hata düzeltmeleri.",
      "Gelecek sürümlere hazırlık.",
    ],
  },
  "1.20.36": {
    en: [
      "Desktop Roam (beta): right-click your floating pet to let it roam naturally across split/open windows and the desktop with smooth physics, velocity tilt and playful cursor reactions; hover and click it to stop.",
      "Updated store copy to highlight Desktop Roam (beta) and Christmas sale support.",
      "Lowered Kiro Themes Lifetime international price label to ~$5.99.",
      "Added small memory and overlay responsiveness improvements.",
    ],
    tr: [
      "Bilgisayarda Gezdir (beta): pet sağ tık menüsünden açınca bölünmüş ve açık pencereler arasında doğal fizikle, hıza bağlı eğimle ve fare tepkileriyle gezinir; üstüne gelip tıklayınca durur.",
      "Mağazada Bilgisayarda Gezdir (beta) özelliği ve indirim rozeti güncellendi.",
      "Kiro Themes Lifetime yurt dışı fiyat etiketi ~$5.99 olarak güncellendi.",
      "Bellek ve pencere uyanma tepkilerinde küçük iyileştirmeler yapıldı.",
    ],
  },
  "1.20.35": {
    en: ["Bug fixes."],
    tr: ["Hata düzeltmeleri."],
  },
  "1.20.33": {
    en: [
      "Fixed top Screen Corners floating next to the notch: enabling Screen Corners now expands the top notch window to full monitor width cleanly.",
      "Fixed premium theme and pet pack downloads: added cross-window sync locking, device condition validation, automatic retry and missing-pet recovery.",
      "Self-hosted UI fonts locally (Inter, Plus Jakarta Sans, Playfair Display) and replaced media icons with Lucide for zero external font requests.",
      "Updated theme names, privacy disclosures, terms of sale and website copy for clarity and compliance.",
    ],
    tr: [
      "Üst çentikte Ekran Köşeleri açılınca kenarlarda beliren siyah köşe kayması düzeltildi; pencere artık tam ekran genişliğine oturuyor.",
      "Premium tema ve pet paketlerinin indirilmesi güçlendirildi: eşzamanlı indirme kilidi, otomatik yeniden deneme ve eksik pet kurtarma eklendi.",
      "Arayüz yazı tipleri tamamen yerel paketlendi ve medya ikonları yenilendi; artık dış font sunucularına istek atılmıyor.",
      "Tema adları, gizlilik politikası, satış koşulları ve web sitesi güncel kodla birebir uyumlu hale getirildi.",
    ],
  },
  "1.20.32": {
    en: [
      "Desktop widgets & fresh look: pin Clock, Weather, System, Media, Note, Water, Calendar, Focus and Prayer cards, plus animated mascot eyes and launch greeting.",
      "Pet AI upgraded: select a screen region to ask questions, capture screenshots and enjoy smarter cursor-follow interactions.",
      "Animated synced lyrics & pin button: smoothly scrolling karaoke lyrics synced live without lag, artist marquee and a tiny player pin toggle.",
      "Control Center & themes: guided breathing, power menu, Keep Awake (Caffeine), all 15 Polar themes (incl. Maple & Sakura) in Lifetime, and smoother wake-up.",
    ],
    tr: [
      "Masaüstü widget'ları ve yenilenen tasarım: Saat, Hava, Sistem, Medya, Not, Su, Takvim, Odak ve Namaz kartları; maskot gözleri ve karşılama animasyonu.",
      "Pet AI güçlendi: ekrandan alan seçip soru sorma, ekran görüntüsüyle analiz ve çok daha akıcı takip modu eklendi.",
      "Animasyonlu şarkı sözleri ve pin tuşu: gecikmesiz canlı senkronla akan karaoke sözler, kayan sanatçı adı ve oynatıcıyı sabitleme tuşu.",
      "Kontrol Merkezi ve temalar: rehberli nefes egzersizi, güç menüsü, Uyanık Tut, tüm 15 tema (Maple ve Sakura dahil) ve daha akıcı performans.",
    ],
  },
  "1.20.31": {
    en: [
      "Desktop widgets: pin Clock, Weather, System, Media, Note, Water, Calendar, Pomodoro and Prayer cards right above your wallpaper.",
      "Notch mascot eyes: Pearl White default, live preview pill and custom colour picker in Settings > Appearance.",
      "Dock & Pet fixes: Unpin keeps running apps visible in the dock, and Pet region select now aligns cleanly across the screen.",
      "Smoother idle wake-up: notch, dock and widgets stay warm in RAM so hovering after a break feels instant.",
    ],
    tr: [
      "Masaüstü widget'ları: Saat, Hava, Sistem, Medya, Not, Su, Takvim, Odak ve Namaz Vakitleri artık masaüstünde sabitleniyor.",
      "Çentik gözleri: Varsayılan İnci Beyazı, canlı önizleme ve özel renk seçici Ayarlar > Görünüm altında eklendi.",
      "Dock ve Pet düzeltmeleri: Sabitlemeyi kaldırınca açık uygulama dock'ta kalıyor; Pet alan seçimi tüm ekrana düzgün oturuyor.",
      "Daha akıcı uyanma: çentik, dock ve widget'lar boşta RAM'den atılmıyor; mola sonrası üzerine gelince donmuyor.",
    ],
  },
  "1.20.29": {
    en: [
      "Kiro Themes Lifetime is now ₺215 in Türkiye (down from ₺230); the discount is live on Polar.",
      "Memory: Kiro's windows now share one renderer, and Settings, Calendar and the hidden pet release their pages when not in use.",
      "Fixed: the top notch opens on hover right after switching from the bottom-right corner, and snow/garlands no longer step while idle.",
      "Fullscreen games switch Kiro to an automatic anti-cheat-safe mode: no input hooks, overlays or game-process boosts while playing.",
    ],
    tr: [
      "Kiro Themes Lifetime Türkiye'de artık ₺215 (₺230'dan indi); indirim Polar'da da yayında.",
      "Bellek: Kiro'nun pencereleri artık tek renderer paylaşıyor; Ayarlar, Takvim ve gizli evcil hayvan kullanılmadığında sayfalarını serbest bırakıyor.",
      "Düzeltildi: üst çentik sağ alt köşeden geçirilir geçirilmez hover ile açılıyor; kar ve çelenkler boşta takırdamıyor.",
      "Tam ekran oyunlarda Kiro otomatik anti-cheat uyumlu moda geçiyor: oyun sırasında girdi kancası, overlay ve oyun sürecine hızlandırma yok.",
    ],
  },
  "1.20.28": {
    en: [
      "Fixed: the collapsed dock kept animating invisible theme layers every frame.",
      "Idle freeze now also pauses Kiro when a panel like Settings is left open and you walk away.",
      "Touching a frozen window wakes it immediately.",
      "Idle memory now settles around 150 MB; active use is WebView2's multi-process footprint.",
    ],
    tr: [
      "Düzeltildi: daraltılmış dock görünmeyen tema katmanlarını her karede çalıştırmaya devam ediyordu.",
      "Ayarlar gibi bir panel açık kalsa bile uzaklaştığında idle freeze artık devreye giriyor.",
      "Donmuş bir pencereye dokunduğunda anında uyanıyor.",
      "Boşta bellek ~150 MB'a iniyor; aktif kullanımdaki değer WebView2'nin çoklu süreç yapısından geliyor.",
    ],
  },
  "1.20.27": {
    en: [
      "Step away and Kiro now freezes its theme, pet and dock animations.",
      "The audio visualizer and background renders pause too, so idle CPU and GPU use drops to almost zero.",
      "Everything resumes within half a second on your first mouse or keyboard input.",
      "Turn it off anytime with the kiro-idle-freeze setting.",
    ],
    tr: [
      "Bilgisayardan uzaklaştığında Kiro artık tema, evcil hayvan ve dock animasyonlarını donduruyor.",
      "Ses görselleştirici ve arka plan çizimleri de duraklıyor; boşta CPU ve GPU kullanımı neredeyse sıfıra iniyor.",
      "İlk fare veya klavye hareketinle yarım saniye içinde her şey kaldığı yerden devam ediyor.",
      "kiro-idle-freeze ayarıyla istediğin zaman kapatabilirsin.",
    ],
  },
  "1.20.26": {
    en: [
      "Fixed: the notch stopped responding when its position was changed.",
      "A damaged notch/dock mode value could drop the notch behind other windows.",
      "The notch and the settings now always agree on fixed, smart or peek.",
      "Settings repairs such a value on its own when it opens.",
    ],
    tr: [
      "Düzeltildi: çentiğin konumu değiştirilince çentik çalışmıyordu.",
      "Bozulmuş çentik/dock modu değeri çentiği diğer pencerelerin arkasına düşürebiliyordu.",
      "Çentik ve Ayarlar artık her zaman aynı modu (sabit, akıllı, göz atma) kullanıyor.",
      "Ayarlar açıldığında böyle bir değeri kendisi onarıyor.",
    ],
  },
  "1.20.25": {
    en: [
      "The theme no longer changes by itself when Kiro starts.",
      "That launch preview is now a switch in Settings > Appearance, off by default.",
      "Turn it on and one unowned theme (and its pet) still shows for 30 seconds.",
      "Dock, shelf and icon fixes are unchanged.",
    ],
    tr: [
      "Kiro açılırken tema artık kendiliğinden değişmiyor.",
      "Açılış önizlemesi artık Ayarlar > Görünüm'de bir anahtar; varsayılan kapalı.",
      "Açarsan sahip olmadığın bir tema ve evcil hayvanı 30 saniye görünür.",
      "Dock, raf ve ikon düzeltmeleri aynen duruyor.",
    ],
  },
  "1.20.24": {
    en: [
      "Drop images on the notch and convert them to PDF, JPG, PNG, WebP or ICO.",
      "Several images can become one PDF, in the order you see them.",
      "Compress to light, balanced or max, and keep the original format.",
      "Saved results land next to the original file instead of a temp folder.",
    ],
    tr: [
      "Görselleri çentiğe bırak; PDF, JPG, PNG, WebP veya ICO'ya çevir.",
      "Birden fazla görseli tek PDF'te birleştir, gördüğün sırayla.",
      "Hafif, dengeli veya maks sıkıştır; istersen formatı koru.",
      "Kaydettiğin sonuç geçici klasör yerine orijinalin yanına gider.",
    ],
  },
  "1.20.23": {
    en: [
      "Apps whose icon could not be read now show their real icon instead of a letter.",
      "A failed icon lookup is retried, so a missing icon no longer stays missing.",
      "The dock's right-click menu can now show the app's own Windows menu.",
      "New \"Reset to default\" button restores the dock menu and clears extra shortcuts.",
    ],
    tr: [
      "İkonu okunamayan uygulamalar artık harf yerine gerçek ikonunu gösteriyor.",
      "Başarısız ikon okuması yeniden deneniyor; eksik ikon eksik kalmıyor.",
      "Dock'un sağ tık menüsü artık uygulamanın kendi Windows menüsünü gösterebiliyor.",
      "Yeni \"Varsayılana dön\" düğmesi menüyü geri getiriyor, ek kısayolları siliyor.",
    ],
  },
};
