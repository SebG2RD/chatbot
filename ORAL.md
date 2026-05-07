# Présentation Orale du Projet Chatbot RAG

**Auteurs** : Yanis & Seb

Bonjour Monsieur, nous vous présentons notre projet de chatbot RAG en Node.js, réalisé à deux. Nous sommes repartis de la base des jours précédents du module, puis nous avons ajouté un mode RAG pour faire de la recherche dans un corpus privé.

Concrètement, un chatbot RAG récupère des passages pertinents dans les documents, puis construit sa réponse à partir de ces passages. Le but est simple : répondre uniquement avec ce qui est écrit dans la documentation, sans inventer d'information.

Le projet s'utilise entièrement dans le terminal, sans interface graphique. La structure suit ce qui était demandé pour le Jour 4 : chaque fichier a un rôle clair.

## 1. L'Architecture du Projet

Nous avons organisé le code en plusieurs fichiers, chacun avec une responsabilité précise, pour qu'il reste lisible et facile à maintenir.

`chatbot.js` est le point d'entrée principal. Il gère les différents modes : un mode simple, un mode avec des outils, et le mode RAG.

`providers.js` s'occupe des appels API. Nous avons intégré Groq, Mistral et Hugging Face, avec un fallback automatique. Si un fournisseur n'est pas accessible, le système passe au suivant. Cela rend le projet plus robuste.

`agent.js` et `tools.js` viennent du Jour 3. Ils permettent au chatbot d'utiliser une calculatrice ou d'obtenir la météo. Cela reste séparé du RAG, comme demandé.

Le cœur du RAG est dans quatre fichiers : `create-index.js` charge les documents et les prépare en vecteurs, `retrieval.js` cherche les passages pertinents, `generation.js` produit la réponse, et `rag-pipeline.js` coordonne l'ensemble.

Pour le Jour 5, nous avons préparé `citations.js` et `guardrails.js`. Ils valident que les réponses citent les sources correctement et appliquent des règles de sécurité : limiter le nombre de mots, refuser les questions trop vagues.

`pinecone-store.js` est optionnel. Si une clé API est fournie, le système bascule sur Pinecone pour le stockage vectoriel. Sinon, il reste local.

Cette modularité rend le code plus lisible et facile à tester.

## 2. Le Pipeline RAG, Étape par Étape

Voici maintenant le fonctionnement du pipeline RAG. Il y a plusieurs étapes bien définies.

Tout commence par le corpus, c'est-a-dire les documents sur lesquels le chatbot s'appuie. Dans notre projet, nous avons trois fichiers en français : `syllabus.txt` pour le programme du module, `faq.txt` pour les questions fréquentes des étudiants, et `projet.txt` pour le brief du projet final. Ces fichiers se complètent bien, ce qui est pratique pour tester des questions qui croisent plusieurs informations.

La première étape, c'est le chunking. Nous découpons les documents en petits morceaux. Par défaut, nous découpons par paragraphes, avec une taille cible de 500 caractères et un chevauchement de 100 caractères. Sur nos trois fichiers, cela donne 36 chunks. Nous veillons à ne jamais couper un paragraphe, pour préserver la cohérence.

Ensuite, les embeddings. Chaque chunk devient un vecteur de 1024 dimensions via `mistral-embed`. Nous traitons les chunks par lots de 32 et nous avons ajouté des tentatives de relance en cas de limite de taux.

Puis, l'indexation. Tout est stocké dans `data/index.json`. Ce fichier contient les vecteurs, les métadonnées (modèle, dimension, stratégie de chunking), et le contenu des chunks.

Quand une question arrive, on entre dans la phase de retrieval. La fonction `retrieveContext` vectorise la question avec le même modèle, calcule la similarité cosinus avec chaque chunk, trie les résultats et retourne les 4 meilleurs par défaut.

Point important : cette fonction récupère uniquement les passages. Elle ne génère jamais de réponse. C'est un choix volontaire, conforme à la consigne.

Enfin, la génération. `generateCompletion` applique un prompt strict : "Réponds uniquement à partir du contexte fourni. Si l'information manque, dis 'Je n'ai pas cette information dans la documentation fournie.'" Nous utilisons une température basse pour limiter les réponses trop créatives. Si le contexte est vide, nous renvoyons directement le message d'erreur, sans appel API.

## 3. La Séparation entre Retrieval et Génération

Cette séparation est volontaire. `retrieveContext` cherche, `generateCompletion` répond. Cela permet de tester chaque partie séparément et de modifier l'une sans casser l'autre.

Par exemple, si nous changeons la stratégie de recherche, nous ne touchons que `retrieval.js`. Et si nous ajustons le prompt, nous ne modifions que `generation.js`.

Cela évite aussi les bugs : si le retrieval ne trouve rien, la génération gère correctement le contexte vide.

## 4. Démonstration

Nous avons préparé quatre scénarios de test dans `rag-pipeline.js`.

Scénario 1 : "À quelle heure commence le module ?" -> Le système trouve la réponse exacte dans `syllabus.txt` et la cite.

Scénario 2 : "Que se passe-t-il si je rends mon projet en retard ?" -> Le système extrait la pénalité correcte de `faq.txt`, même si la question est reformulée.

Scénario 3 : "Quel modèle d'embeddings est recommandé et de quel provider vient sa clé ?" -> L'information vient de deux fichiers, et le système les assemble.

Scénario 4 : "Prix d'un abonnement Netflix ?" -> Le système répond : "Je n'ai pas cette information dans la documentation fournie." Pas d'invention.

Latence typique : 150-400 ms pour le retrieval, 150-300 ms pour la génération via Groq.

## 5. Les Bonus Implémentés

Bonus 1 : Évaluation du top-k. `scripts/eval-topk.js` teste les scénarios avec topK = 1, 2, 4, 6. Cela montre comment la qualité évolue.

Bonus 2 : Trois stratégies de chunking (paragraphe, fixe, phrase), comparées par `scripts/eval-chunking.js`. C'est configurable via des flags.

Bonus 3 : Réponse prudente. Prompt strict + court-circuit si contexte vide.

Bonus 4 : Jour 5. `citations.js` valide les sources, `guardrails.js` détecte les problèmes. 21 tests unitaires passent.

Bonus 5 : Outils séparés. Le Tool Use du Jour 3 est conservé, mais bien isolé.

Bonus architecture : Pinecone est optionnel. Le système bascule automatiquement si la clé est présente, sinon il reste en local.

## 6. Limites Observées

Le score de similarité cosinus seul n'est pas un filtre fiable pour le hors-corpus. Même une question étrangère obtient un score élevé. Le vrai garde-fou, c'est le prompt système strict.

L'index est statique. Régénération manuelle si le corpus change. C'est volontaire, mais en production, on voudrait une mise à jour automatique.

Pas de reranking : c'est suffisant pour un petit corpus, mais à ajouter pour un corpus plus gros.

Coûts : chaque question consomme des tokens. C'est gérable ici, mais à surveiller en production.

## 7. Conclusion

Ce projet nous a permis de comprendre concrètement comment fonctionne un système de recherche et de génération. La séparation des responsabilités, les embeddings et les garde-fous contre les réponses incorrectes sont des points que nous maîtrisons maintenant beaucoup mieux.

L'architecture est prête pour le Jour 5, avec les modules de validation et de gestion des coûts.

Merci de votre écoute. Avez-vous des questions ?
