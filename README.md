# Assistant RAG — Chatbot Node.js sur corpus privé

**Auteurs** : Yanis & Seb

> Projet de module, jours 2 à 5.
> Chatbot en ligne de commande qui répond à partir d'un corpus privé (syllabus, FAQ, brief projet), cite ses sources et sait dire « je ne trouve pas » quand l'information n'est pas disponible.

---

## Table des Matières

1. [Description Détaillée](#1-description-détaillée)
2. [Objectif](#2-objectif)
3. [Fonctionnalités](#3-fonctionnalités)
4. [Stack Technique](#4-stack-technique)
5. [Architecture](#5-architecture)
6. [Installation Étape par Étape](#6-installation-étape-par-étape)
7. [Configuration](#7-configuration)
8. [Usage](#8-usage)
9. [Exemples d'Utilisation](#9-exemples-dutilisation)
10. [Tests](#10-tests)
11. [Garde-fous et Limites](#11-garde-fous-et-limites)
12. [Coûts d'Inférence](#12-coûts-dinférence)
13. [Valeur Démontrée](#13-valeur-démontrée)
14. [Améliorations Possibles](#14-améliorations-possibles)
15. [API Reference](#15-api-reference)
16. [Contribution](#16-contribution)
17. [Licence](#17-licence)
18. [FAQ](#18-faq)
19. [Annexes](#19-annexes)

---

## 1. Description Détaillée

Ce projet est un chatbot en ligne de commande développé en Node.js. Il répond à des questions à partir de trois documents texte : `syllabus.txt`, `faq.txt`, et `projet.txt`. Le système récupère les passages pertinents du corpus, puis construit une réponse en se basant sur ces passages. Cela limite les réponses inventées et permet d'afficher les sources.

Le chatbot se lance dans le terminal et reste simple à utiliser. Il intègre des règles pour limiter les coûts, contrôler la longueur des réponses, et éviter les questions trop vagues. Il prend en charge plusieurs fournisseurs (Groq, Mistral, Hugging Face) avec un mécanisme de fallback automatique si un service n'est pas disponible.

Le projet a été construit en suivant les étapes des jours 2 à 5 du module. Il inclut aussi des scripts pour tester, valider les citations, et comparer des choix de configuration.

## 2. Objectif

L'objectif principal est de créer un assistant fiable pour les étudiants de niveau Bac+3, leur permettant de retrouver rapidement des informations dans la documentation interne d'un module universitaire. Les besoins clés sont :

- **Éviter les réponses inventées** : le chatbot doit s'appuyer uniquement sur les documents du corpus.
- **Transparence** : chaque réponse cite ses sources, avec le nom du fichier et un score de pertinence.
- **Honnêteté** : le chatbot indique quand il ne trouve pas l'information demandée.
- **Explication** : le projet montre comment le système fonctionne et comment il a été construit.

Le projet montre une approche pratique de la gestion des API, de la recherche de documents, et de la structure d'un projet JavaScript.

## 3. Fonctionnalités

- **Retrieval Vectoriel** : Recherche basée sur la similarité cosinus utilisant des embeddings `mistral-embed` de dimension 1024.
- **Génération Ancrée** : Production de réponses via la fonction `generateCompletion()` avec un prompt système strict.
- **Affichage des Sources** : Chaque réponse inclut le nom du fichier source, la section, et le score de similarité.
- **Réponse "Je ne sais pas"** : Fallback automatique pour les questions hors corpus, contextes faibles, ou questions trop vagues.
- **Garde-fous Coût** : Limitation à top-k ≤ 3, maximum 3 chunks injectés, réponses ≤ 120 mots, cache mémoire, refus des questions trop courtes.
- **Validation des Citations** : Détection automatique des citations hallucinées ou incorrectes.
- **Multi-Provider** : Support de Groq, Mistral, et Hugging Face avec fallback automatique.
- **Tool Use** : Fonctionnalités héritées du Jour 3 (calculatrice, météo) conservées pour le mode chatbot général.
- **Indexation Alternative** : Possibilité d'utiliser Pinecone comme backend vectoriel (optionnel).

## 4. Stack Technique

| Brique | Choix | Justification |
| --- | --- | --- |
| Runtime | **Node.js 18+** | Utilise `fetch` natif, évite les bundlers complexes |
| Langage | JavaScript (CommonJS) | Simple, lisible, sans transpilation nécessaire |
| Providers | **Groq** (Llama 3.1 8B, défaut), **Mistral**, **Hugging Face** | Choix pratico-pratiques selon les clés disponibles |
| Embeddings | `mistral-embed` (dim 1024) | Modèle bien adapté au contenu en français |
| Vector Store | JSON local (`data/index.json`) — **Pinecone** en option | Simple en local, option cloud si besoin |
| Dépendance | `dotenv` | Chargement sécurisé des variables d'environnement |

> Le projet n'utilise pas de framework lourd comme LangChain ou LlamaIndex. Le code reste simple et explicite pour bien comprendre chaque étape.

## 5. Architecture

```
chatBot/
├─ chatbot.js           # Interface CLI principale (modes: simple, tools, RAG)
├─ providers.js         # Gestion multi-provider et fonction askModel()
├─ create-index.js      # Chargement, chunking, embeddings, écriture de l'index
├─ retrieval.js         # Fonction retrieveContext() pour la recherche vectorielle
├─ generation.js        # Fonction generateCompletion() pour la génération ancrée
├─ rag-pipeline.js      # Orchestrateur answerQuestion() avec garde-fous
├─ guardrails.js        # Politique Jour 5: top-k, mots, cache, refus
├─ citations.js         # Extraction et validation des citations
├─ agent.js + tools.js  # Tool Use Jour 3 (calculatrice + météo)
├─ pinecone-store.js    # Backend vectoriel optionnel (Pinecone)
├─ data/
│  ├─ syllabus.txt      # Corpus: syllabus du module
│  ├─ faq.txt           # Corpus: FAQ étudiante
│  ├─ projet.txt        # Corpus: brief projet final
│  └─ index.json        # Vecteurs générés (à régénérer si corpus modifié)
└─ scripts/
   ├─ test-j5.js        # 7 tests obligatoires Jour 5 + tableau récapitulatif
   ├─ test-citations.js # 21 tests unitaires citations + garde-fous
   ├─ eval-topk.js      # Comparaison des valeurs de topK (bonus)
   ├─ eval-chunking.js  # Comparaison stratégies de chunking (bonus)
   └─ index-pinecone.js # Push des vecteurs vers Pinecone (optionnel)
```

**Séparation des Responsabilités** :

- `retrieval.js` : Ne génère **jamais** de réponse, retourne uniquement des chunks pertinents.
- `generation.js` : Ne fait **jamais** de retrieval, reçoit un contexte textuel prêt à l'emploi.
- `rag-pipeline.js` : Orchestre retrieval et génération, applique les garde-fous.
- `chatbot.js` : Interface CLI pure, branche vers les différents modes.

Cette architecture modulaire facilite les tests, la maintenance, et l'extension du système.

## 6. Installation Étape par Étape

### Prérequis Système

- **Node.js** version 18 ou supérieure (vérifiez avec `node --version`)
- Un éditeur de texte ou IDE (recommandé : VS Code)
- Accès à Internet pour les appels API

### Étape 1: Clonage ou Téléchargement

Si vous utilisez Git :
```bash
git clone <url-du-repo>
cd chatBot
```

Sinon, téléchargez l'archive ZIP et extrayez-la dans un dossier.

### Étape 2: Installation des Dépendances

```bash
npm install
```

Cette commande installe le package `dotenv` nécessaire pour la gestion des variables d'environnement.

### Étape 3: Configuration des Clés API

Créez un fichier `.env` à la racine du projet :

```bash
touch .env
```

Éditez ce fichier avec vos clés API (au minimum une) :

```
GROQ_API_KEY=votre_clé_groq_ici
MISTRAL_API_KEY=votre_clé_mistral_ici
HUGGINGFACE_API_KEY=votre_clé_huggingface_ici
# Optionnel pour Pinecone
PINECONE_API_KEY=votre_clé_pinecone_ici
PINECONE_INDEX_HOST=votre_host_pinecone_ici
```

**Important** : Ne partagez jamais ce fichier `.env` (ajoutez-le à `.gitignore`).

### Étape 4: Indexation du Corpus

```bash
npm run rag:index
```

Cette commande génère le fichier `data/index.json` contenant les vecteurs des documents. À exécuter une seule fois ou après modification du corpus.

### Étape 5: Vérification de l'Installation

Lancez les tests pour vérifier que tout fonctionne :

```bash
npm test
```

Si tous les tests passent, l'installation est réussie.

## 7. Configuration

### Variables d'Environnement

| Variable | Obligatoire | Description |
| --- | --- | --- |
| `GROQ_API_KEY` | Oui* | Clé API pour Groq (fournisseur par défaut) |
| `MISTRAL_API_KEY` | Oui | Clé API pour Mistral (nécessaire pour les embeddings) |
| `HUGGINGFACE_API_KEY` | Non | Clé API alternative pour Hugging Face |
| `PINECONE_API_KEY` | Non | Clé pour utiliser Pinecone comme backend |
| `PINECONE_INDEX_HOST` | Non | Host de l'index Pinecone |

*Au moins une clé de fournisseur LLM est requise.

### Configuration Avancée

Le système utilise des politiques configurables dans `guardrails.js` :

- `maxTopK`: Nombre maximum de chunks récupérés (défaut: 3)
- `maxAnswerWords`: Longueur maximale de la réponse (défaut: 120)
- `minQuestionChars`: Nombre minimum de caractères dans la question (défaut: 8)
- `cacheSize`: Taille du cache mémoire (défaut: 50)

Modifiez ces valeurs directement dans le code si nécessaire.

## 8. Usage

### Commandes Principales

```bash
# Mode RAG interactif
npm run rag

# Tests automatiques
npm run rag:test

# Tests Jour 5
npm test

# Tests citations
npm run test:citations

# Mode Tool Use (héritage Jour 3)
npm start
```

### Options de Ligne de Commande

Pour `node chatbot.js` :

- `--rag`: Active le mode RAG
- `--simple`: Mode chat basique
- `--provider <nom>`: Choisit le fournisseur (groq, mistral, huggingface)
- `--model <nom>`: Spécifie le modèle à utiliser

### Scripts Disponibles

- `scripts/eval-topk.js`: Compare les performances avec différentes valeurs de topK
- `scripts/eval-chunking.js`: Compare les stratégies de chunking
- `scripts/index-pinecone.js`: Pousse l'index vers Pinecone

## 9. Exemples d'Utilisation

### Session Interactive RAG

```
$ npm run rag

🧠 CHATBOT RAG — Pipeline vectorielle sur corpus privé
🛡️ Garde-fous J5: top-k≤3, ≤120 mots, refus questions vagues, cache.

Toi > À quelle heure commence le module chaque matin ?

[Étape 1] Question reçue: À quelle heure commence le module chaque matin ?
[Étape 2] 🔍 retrieveContext + generateCompletion...
[Étape 3] 💬 Réponse finale:
======================================================================
Le module commence chaque matin à 9h00 et se termine à 17h30. [syllabus.txt]
======================================================================

📚 Sources utilisées:
   1. syllabus.txt — Modalités pratiques (score=0.838)
   2. faq.txt — Et si la question vient d'un bug du sujet ? (score=0.837)
   3. syllabus.txt — Communication (score=0.826)
```

### Cas Hors Corpus

```
Toi > Quel est le prix d'un abonnement Netflix Premium en France ?

💬 Réponse:
Je ne trouve pas cette information dans le corpus disponible.
```

### Utilisation Programmatique

```javascript
const { answerQuestion } = require('./rag-pipeline');

const response = await answerQuestion("À quelle heure commence le module ?");
console.log(response.answer);
console.log(response.sources);
```

## 10. Tests

### Tests Obligatoires Jour 5

Le script `npm test` exécute 7 tests couvrant :

| # | Type | Question | Vérification |
| - | --- | --- | --- |
| 1 | Simple | « À quelle heure commence le module ? » | Réponse exacte + source citée |
| 2 | Reformulée | « Que se passe-t-il si je rends en retard ? » | Pénalité retard correcte |
| 3 | Ambiguë | « C'est combien ? » | Refus poli |
| 4 | Hors corpus | Prix Netflix | Fallback « je ne trouve pas... » |
| 5 | Contexte vide | « ? » | Refus, 0 appel API |
| 6 | Source affichée | Modèle d'embeddings | Citation présente |
| 7 | Je ne sais pas | Restaurant à Tokyo | Refus propre |

**Résultat actuel : 7/7 tests passés ✅**

### Tests Citations

`npm run test:citations` exécute 21 tests unitaires sans appels API :
- Extraction de citations
- Détection d'hallucinations
- Validation des garde-fous

### Tests de Performance

- `scripts/eval-topk.js`: Comparaison topK = {1, 2, 4, 6}
- `scripts/eval-chunking.js`: Comparaison stratégies chunking

## 11. Garde-fous et Limites

### Politique Jour 5 Appliquée

| Garde-fou | Valeur | But |
| --- | --- | --- |
| `topK` max | 3 | Limite chunks scorés |
| `maxChunks` injectés | 3 | Borne taille contexte |
| `maxAnswerWords` | 120 | Borne longueur réponse |
| `minBestScore` | 0.4 | Détecte retrieval faible |
| `minQuestionChars` | 8 | Refuse questions vagues |
| Cache mémoire | 50 entrées | Évite redondances |
| Appels génération | 1 | +1 retry si échec |

### Limites Connues

- **Filtrage hors-corpus** : Le score cosinus seul n'est pas fiable ; le prompt système est le vrai garde-fou.
- **Index figé** : Régénération manuelle requise après modification du corpus.
- **Pas de reranking** : Suffisant pour corpus petit, mais recommandé pour plus gros.
- **Mono-langue** : Optimisé pour le français.

## 12. Coûts d'Inférence

| Source | Impact | Mitigation |
| --- | --- | --- |
| Embeddings question | ~50 tokens/appel | Inévitable |
| Embeddings corpus | 1× à l'indexation | Batch de 32 |
| Génération | ~700 tokens total | topK≤3, réponse≤120 mots |
| Questions répétées | Cache | 50 entrées mémoire |
| Questions vagues | Refus | 0 token consommé |

Coût typique : ~750 tokens par échange avec Groq.

## 13. Valeur Démontrée

Ce projet prouve la maîtrise de :
- Consommation d'API IA (multi-provider, erreurs, fallback)
- Pipeline RAG complète sans framework
- Priorisation fiabilité (sources, refus, cache)
- Gestion coûts d'inférence

Idéal pour profils RAG en stage/alternance.

## 14. Améliorations Possibles

- Logging structuré (latence, tokens, scores)
- Reranker (BM25, cross-encoder)
- Reformulation automatique des questions
- Interface web (Express + HTML)
- Évaluation automatisée sur dataset

## 15. API Reference

### Fonctions Principales

#### `retrieveContext(question, options)`

- **Paramètres** : `question` (string), `options` (object avec topK, seuil)
- **Retour** : `{ chunks: [...], context: string }`
- **Description** : Recherche vectorielle, retourne chunks pertinents et contexte formaté.

#### `generateCompletion(question, context)`

- **Paramètres** : `question` (string), `context` (string)
- **Retour** : `{ answer: string, sources: [...] }`
- **Description** : Génère réponse ancrée sur le contexte.

#### `answerQuestion(question)`

- **Paramètres** : `question` (string)
- **Retour** : Objet avec réponse, sources, métadonnées
- **Description** : Pipeline complète RAG avec garde-fous.

## 16. Contribution

1. Fork le repository
2. Créez une branche feature (`git checkout -b feature/nouvelle-fonction`)
3. Committez vos changements (`git commit -am 'Ajoute nouvelle fonctionnalité'`)
4. Pushez la branche (`git push origin feature/nouvelle-fonction`)
5. Ouvrez une Pull Request

### Guidelines

- Respectez la séparation retrieval/génération
- Ajoutez des tests pour nouvelles fonctionnalités
- Documentez les changements dans le README
- Utilisez ESLint pour la qualité du code

## 17. Licence

Ce projet est sous licence MIT. Voir le fichier LICENSE pour plus de détails.

## 18. FAQ

**Q: Le système peut-il répondre en anglais ?**
R: Oui, mais le corpus est en français. Les embeddings sont multilingues, mais la réponse peut mélanger les langues.

**Q: Comment ajouter de nouveaux documents au corpus ?**
R: Ajoutez des fichiers .txt dans `data/`, puis relancez `npm run rag:index`.

**Q: Que faire si les tests échouent ?**
R: Vérifiez vos clés API dans `.env` et assurez-vous que Node.js 18+ est installé.

**Q: Puis-je utiliser d'autres modèles d'embeddings ?**
R: Actuellement fixé à `mistral-embed`, mais le code est modulaire pour extension.

## 19. Annexes

### A. Démarrage Rapide RAG

```bash
node create-index.js    # Construit data/index.json
node rag-pipeline.js    # Joue scénarios test
node chatbot.js --rag   # Chat interactif
```

### B. Stratégies de Chunking

- `paragraph`: Défaut, préserve la cohérence
- `fixed`: Taille fixe, simple
- `sentence`: Par phrase, granulaire

### C. Modes Chatbot

| Commande | Mode |
| --- | --- |
| `node chatbot.js` | Tool Use |
| `node chatbot.js --simple` | Chat basique |
| `node chatbot.js --rag` | RAG vectoriel |

### D. Backend Pinecone

Activé si `PINECONE_API_KEY` et `PINECONE_INDEX_HOST` définis. Fallback automatique sur local sinon.

---

> **Conclusion** — Ce projet est conçu pour être honnête, transparent, prévisible et lisible. Il démontre une compréhension profonde des systèmes RAG et des bonnes pratiques de développement IA.# chatbot
