// ============================================================
//  LES CASES DU DOSSIER — c'est ce fichier qu'on modifie
//  pour ajouter, enlever ou déplacer une case.
//  t    : titre affiché
//  mots : mots cherchés dans le règlement
//  art  : numéro d'article dans les anciens PLU (U 6, U 7…)
//  auto : case remplie par une autre source que le règlement
// ============================================================
const CASES = [
  { k: "voie", t: "Implantation par rapport à la voirie", mots: ["alignement", "voie", "emprise publique", "emprises publiques", "recul"], art: 6 },
  { k: "lim",  t: "Limites séparatives",                  mots: ["limite séparative", "limites séparatives"], art: 7 },
  { k: "haut", t: "Hauteur",                              mots: ["hauteur", "égout", "faîtage", "acrotère"], art: 10 },
  { k: "emp",  t: "Emprise au sol",                       mots: ["emprise au sol"], art: 9 },
  { k: "toit", t: "Toiture",                              mots: ["toiture", "ardoise", "tuile", "couverture", "matériaux"], art: 11 },
  { k: "pente", t: "Pente de toiture",                    mots: ["pente", "degrés", "°", "inclinaison"], art: 11 },
  { k: "fac",  t: "Façades",                              mots: ["enduit", "façade", "façades"], art: 11 },
  { k: "men",  t: "Menuiseries et couleurs",              mots: ["menuiserie", "menuiseries", "volet", "volets", "coloris"], art: 11 },
  { k: "clo",  t: "Clôtures",                             mots: ["clôture", "clôtures", "mur bahut", "haie"], art: 11 },
  { k: "sta",  t: "Stationnement",                        mots: ["stationnement", "places"], art: 12 },
  { k: "vert", t: "Espaces verts",                        mots: ["espaces verts", "plantation", "arbre", "pleine terre", "espaces libres"], art: 13 },
  { k: "pluv", t: "Eaux pluviales",                       mots: ["eaux pluviales", "pluviales", "pluvial", "infiltration", "ruissellement", "récupération des eaux"], art: 4 },
  { k: "puis", t: "Puisard",                              mots: ["puisard", "infiltration", "pluviales", "réseau", "raccordement", "à la parcelle"], art: 4 },
  { k: "ann",  t: "Annexes et abris de jardin",           mots: ["annexe", "annexes", "abri de jardin", "abris"], art: 7 },
  { k: "sol",  t: "Panneaux solaires",                    mots: ["panneaux", "photovoltaïque", "solaires", "capteurs"], art: 11 },
  { k: "abf",  t: "ABF (monument historique)",            auto: "abf" },
  { k: "risq", t: "Risques",                              auto: "risques" }
];
// ============================================================
//  NOMS DES CASES affichés dans l'appli, dans l'ordre (1 à 10).
//  Vide = case sans nom pour l'instant. Donnés par Manu.
// ============================================================
const NOMS_CASES = [
  "Distance implantation de la maison par rapport à la voirie",
  "Distance des limites séparatives",
  "Hauteur de la construction",
  "Nature de la toiture, forme et matériaux",
  "Degré de pente de la toiture",
  "Écoulement des eaux de pluie",
  "Puisard : oui ou non (infiltration ou raccordement au réseau)",
  "Superficie maximum de l'emprise au sol de la maison",
  "Menuiseries matière et forme",
  "Clôtures : hauteur et matériaux",
  "ABF : Bâtiments de France, oui ou non",
  "Risques : argiles (aléa fort, moyen, faible)"
];

const APP_VERSION = "1.0 · 30/11/2026";
