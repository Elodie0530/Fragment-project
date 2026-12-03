/* Proposition de Claude AI :
 - organisation de la carte sous forme de graphe planaire
 - représentation des renvois vers les chapitres via des pastilles cliquables

  Version expérimentale adaptée :
  - ajustements des dimensions et de l'espacement de la carte
  - ajustements de l'affichage et du comportement des pastilles
  
  Défauts identifiés :
  - la carte reste trop étendue
  - les pastilles de renvoi rendent le parcours difficile à suivre et à reconstituer
  
  Cette version est conservée comme référence expérimentale
  ------------------*/

import { useEffect, useRef, useState } from "react";
// réglages de la carte
// "curve" : courbes douces / "elbow" : traits à angles droits arrondis
const EDGE_STYLE = "elbow";

const MAP = {
  nodeWidth: 112,
  nodeHeight: 58,
  pillWidth: 64,
  pillHeight: 26,
  gapX: 35,
  gapY: 22,
  pillGapY: 8,
  padding: 30,
};

// tracé des liens (tous vont de la droite d'un nœud à sa gauche)
const curvePath = (startX, startY, endX, endY) => {
  const control = (endX - startX) * 0.5;

  return `M ${startX} ${startY}
          C ${startX + control} ${startY},
            ${endX - control} ${endY},
            ${endX} ${endY}`;
};

const elbowPath = (startX, startY, endX, endY) => {
  const deltaY = endY - startY;

  if (Math.abs(deltaY) < 1) return `M ${startX} ${startY} L ${endX} ${endY}`;

  const middleX = startX + (endX - startX) / 2;
  const direction = deltaY > 0 ? 1 : -1;
  const radius = Math.min(8, Math.abs(deltaY) / 2, (endX - startX) / 4);

  return `M ${startX} ${startY}
          L ${middleX - radius} ${startY}
          Q ${middleX} ${startY} ${middleX} ${startY + direction * radius}
          L ${middleX} ${endY - direction * radius}
          Q ${middleX} ${endY} ${middleX + radius} ${endY}
          L ${endX} ${endY}`;
};

const edgePath = EDGE_STYLE === "elbow" ? elbowPath : curvePath;

// construction de la carte
/*
  Principe : la carte est un arbre. Chaque chapitre est dessiné une seule
  fois, à la suite du chapitre qui permet de l'atteindre en premier. Tous
  les autres passages (retours en arrière, convergences) aboutissent à une
  petite pastille de renvoi « ↩ 2 » ou « → 6 » qui référence le même
  chapitre réel (même identifiant technique, même numéro visible).
  Aucun passage n'est supprimé : chaque action de la base correspond à
  exactement un lien dessiné. Comme un arbre n'a pas de croisement, la carte
  n'en a aucun non plus.
*/
const buildMapLayout = (chapters) => {
  const {
    nodeWidth,
    nodeHeight,
    pillWidth,
    pillHeight,
    gapX,
    gapY,
    pillGapY,
    padding,
  } = MAP;

  const chaptersById = new Map(
    chapters.map((chapter) => [chapter.id, chapter]),
  );

  // passages sortants dans l'ordre du livre, sans doublon (l'identifiant 1 signale la fin de partie)
  const outgoing = new Map();

  chapters.forEach((chapter) => {
    const seen = new Set();
    const targets = [];

    [...(chapter.actions ?? [])]
      .sort((a, b) => a.position - b.position)
      .forEach(({ end_id }) => {
        if (end_id === 1 || !chaptersById.has(end_id) || seen.has(end_id)) {
          return;
        }

        seen.add(end_id);
        targets.push(end_id);
      });

    outgoing.set(chapter.id, targets);
  });

  // niveaux par parcours en largeur depuis le chapitre de départ
  const level = new Map();
  const discovered = [];
  const startChapter =
    chapters.find((chapter) => chapter.is_first) ?? chapters[0];

  // les chapitres inaccessibles depuis le départ forment leurs propres racines
  [startChapter, ...chapters].forEach((root) => {
    if (level.has(root.id)) return;

    level.set(root.id, 0);
    discovered.push(root.id);

    const queue = [root.id];

    for (let index = 0; index < queue.length; index += 1) {
      const id = queue[index];

      outgoing.get(id).forEach((nextId) => {
        if (level.has(nextId)) return;

        level.set(nextId, level.get(id) + 1);
        discovered.push(nextId);
        queue.push(nextId);
      });
    }
  });

  // parent dans l'arbre : parmi les chapitres du niveau précédent qui mènent à ce chapitre, on retient celui du milieu pour équilibrer la carte
  const discoveryIndex = new Map(discovered.map((id, index) => [id, index]));
  const candidatesByChapter = new Map();

  chapters.forEach((chapter) => {
    outgoing.get(chapter.id).forEach((targetId) => {
      if (level.get(targetId) !== level.get(chapter.id) + 1) return;

      if (!candidatesByChapter.has(targetId)) {
        candidatesByChapter.set(targetId, []);
      }

      candidatesByChapter.get(targetId).push(chapter.id);
    });
  });

  const parentOf = new Map();

  candidatesByChapter.forEach((candidates, targetId) => {
    candidates.sort((a, b) => discoveryIndex.get(a) - discoveryIndex.get(b));
    parentOf.set(targetId, candidates[Math.floor((candidates.length - 1) / 2)]);
  });

  // enfants de chaque chapitre : le vrai chapitre s'il est dessiné à sa suite, sinon une pastille de renvoi
  const childrenOf = new Map(chapters.map((chapter) => [chapter.id, []]));

  chapters.forEach((chapter) => {
    outgoing.get(chapter.id).forEach((targetId) => {
      if (parentOf.get(targetId) === chapter.id) {
        childrenOf.get(chapter.id).push({ type: "chapter", targetId });
      } else {
        const isBack = level.get(targetId) <= level.get(chapter.id);

        childrenOf.get(chapter.id).push({ type: "jump", targetId, isBack });
      }
    });
  });

  // hauteur réservée à chaque sous-arbre
  const nodeSlot = nodeHeight + gapY;
  const jumpSlot = pillHeight + pillGapY;
  const spans = new Map();

  const measure = (id) => {
    let total = 0;

    childrenOf.get(id).forEach((child) => {
      total += child.type === "chapter" ? measure(child.targetId) : jumpSlot;
    });

    const span = Math.max(nodeSlot, total);

    spans.set(id, { span, total });

    return span;
  };

  // positionnement : chaque chapitre est centré en face de ses enfants
  const nodes = [];
  const edges = [];

  const place = (id, top) => {
    const { span, total } = spans.get(id);
    const chapterLevel = level.get(id);
    const centerY = top + span / 2;

    nodes.push({
      key: `chapter-${id}`,
      type: "chapter",
      chapter: chaptersById.get(id),
      level: chapterLevel,
      x: padding + chapterLevel * (nodeWidth + gapX),
      y: centerY - nodeHeight / 2,
      width: nodeWidth,
      height: nodeHeight,
    });

    let cursor = top + (span - total) / 2;

    childrenOf.get(id).forEach((child) => {
      const edgeId = `${id}-${child.targetId}`;

      if (child.type === "chapter") {
        place(child.targetId, cursor);

        edges.push({
          id: edgeId,
          from: `chapter-${id}`,
          to: `chapter-${child.targetId}`,
        });

        cursor += spans.get(child.targetId).span;
      } else {
        const jumpLevel = chapterLevel + 1;

        nodes.push({
          key: `jump-${edgeId}`,
          type: "jump",
          chapter: chaptersById.get(child.targetId),
          sourceChapterId: id,
          isBack: child.isBack,
          level: jumpLevel,
          x: padding + jumpLevel * (nodeWidth + gapX),
          y: cursor + jumpSlot / 2 - pillHeight / 2,
          width: pillWidth,
          height: pillHeight,
        });

        edges.push({
          id: edgeId,
          from: `chapter-${id}`,
          to: `jump-${edgeId}`,
        });

        cursor += jumpSlot;
      }
    });
  };

  let nextRootTop = 0;

  chapters.forEach((chapter) => {
    if (level.get(chapter.id) !== 0) return;

    const span = measure(chapter.id);

    place(chapter.id, nextRootTop);
    nextRootTop += span;
  });

  const maxLevel = Math.max(...nodes.map((node) => node.level));

  return {
    nodes,
    edges,
    arcIds: new Set(edges.map((edge) => edge.id)),
    width: padding * 2 + (maxLevel + 1) * (nodeWidth + gapX),
    height: padding * 2 + nextRootTop,
  };
};

// composant
function TreeProgressChapters({
  chapters = [],
  visitLog = [],
  mapPassageLog = [],
}) {
  const [selectedPassage, setSelectedPassage] = useState(null);
  const [selectedMapChapter, setSelectedMapChapter] = useState(null);

  const endGamePathPlayedRef = useRef(null);
  const [selectedJumpKey, setSelectedJumpKey] = useState(null);

  useEffect(() => {
    if (selectedPassage === null && selectedMapChapter === null) return;

    const handleClickOutside = (event) => {
      if (!endGamePathPlayedRef.current?.contains(event.target)) {
        setSelectedPassage(null);
        setSelectedMapChapter(null);
        setSelectedJumpKey(null);
      }
    };

    document.addEventListener("pointerdown", handleClickOutside);

    return () => {
      document.removeEventListener("pointerdown", handleClickOutside);
    };
  }, [selectedPassage, selectedMapChapter, selectedJumpKey]);

  if (chapters.length === 0) {
    return <p>Aucun chapitre à afficher.</p>;
  }

  // références des chapitres par numéro visible
  const chaptersByNumber = new Map(
    chapters.map((chapter) => [chapter.number, chapter]),
  );

  // construction textuel des passages, titres et versions y attenantes
  let haveFragment = false;

  const passages = mapPassageLog.map((chapterNumber) => {
    const chapter = chaptersByNumber.get(chapterNumber);

    if (chapter.is_first) haveFragment = false;
    else if (chapter.gives_fragment) haveFragment = true;

    return {
      title: chapter.title,
      state: haveFragment ? "insane" : "normal",
      version: haveFragment && chapter.text_insane ? "insane" : "normal",
      gives_fragment: chapter.gives_fragment,
    };
  });

  const selectedPassageIndexes =
    selectedPassage !== null
      ? [selectedPassage]
      : mapPassageLog
          .map((chapterNumber, index) =>
            chapterNumber === selectedMapChapter ? index : null,
          )
          .filter((index) => index !== null);

  // versions déjà lues par le joueur
  const readVersionsByChapter = new Map();

  visitLog.forEach(({ chapterId: chapterNumber, version }) => {
    if (!readVersionsByChapter.has(chapterNumber)) {
      readVersionsByChapter.set(chapterNumber, new Set());
    }

    readVersionsByChapter.get(chapterNumber).add(version);
  });

  // chapitres parcourus en état de Folie
  const chaptersVisitedStateInsane = new Set();
  mapPassageLog.forEach((chapterNumber, index) => {
    if (passages[index].state === "insane") {
      chaptersVisitedStateInsane.add(chapterNumber);
    }
  });

  // couleur d'un chapitre (ou de sa pastille de renvoi) selon le parcours
  const getNodeClass = (chapter) => {
    const versions = readVersionsByChapter.get(chapter.number);

    const normalRead = versions?.has("normal") ?? false;
    const insaneRead = versions?.has("insane") ?? false;
    const insaneStateVisited = chaptersVisitedStateInsane.has(chapter.number);

    if (normalRead && insaneRead) return "chapterCard-both";
    if (insaneStateVisited || insaneRead) return "chapterCard-insane";
    if (normalRead) return "chapterCard-normal";

    return "";
  };

  // chapitres réellement parcourus dans l'aventure
  const visitedChapterIds = new Set(
    mapPassageLog
      .map((chapterNumber) => chaptersByNumber.get(chapterNumber)?.id)
      .filter((chapterId) => chapterId !== undefined),
  );

  // chapitres, pastilles de renvoi et liens de la carte
  const layout = buildMapLayout(chapters);
  const nodesByKey = new Map(layout.nodes.map((node) => [node.key, node]));

  // identification des passages réellement parcourus
  const playedConnections = new Map();

  for (let index = 1; index < mapPassageLog.length; index += 1) {
    const previousChapter = chaptersByNumber.get(mapPassageLog[index - 1]);
    const currentChapter = chaptersByNumber.get(mapPassageLog[index]);

    if (!previousChapter || !currentChapter) continue;

    const edgeId = `${previousChapter.id}-${currentChapter.id}`;

    if (!layout.arcIds.has(edgeId)) continue;

    const state = passages[index - 1].state;
    playedConnections.set(edgeId, state);
  }

  // les passages parcourus sont dessinés au-dessus des autres
  const orderedConnections = [...layout.edges].sort(
    (a, b) =>
      Number(playedConnections.has(a.id)) - Number(playedConnections.has(b.id)),
  );

  return (
    <section className="bookTreeProgressChapters">
      <h3>Carte du récit</h3>

      <p>
        {readVersionsByChapter.size} chapitres découverts sur {chapters.length}.
      </p>

      <div className="endGame_log">
        <h4>Votre progression dans l'histoire</h4>
        <p className="introProgress_text">
          Vous pouvez cliquer sur les numéros des chapitres pour afficher leur
          titre et l'état dans lequel ils ont été parcourus. <br /> Les
          chapitres portant une étoile ★ indiquent que vous avez trouvé un
          fragment.
        </p>

        <div ref={endGamePathPlayedRef} className="endGame_pathPlayed_log">
          {mapPassageLog.map((chapterNumber, index) => (
            <span key={index}>
              <button
                type="button"
                className={`endGame_pathPlayed_button ${
                  selectedPassage === index ? "selected" : ""
                } ${passages[index].gives_fragment ? "hasFragment" : ""}`}
                onClick={() => {
                  setSelectedPassage(index);
                  setSelectedMapChapter(null);
                  setSelectedJumpKey(null);
                }}
              >
                {chapterNumber}
              </button>
              {index < mapPassageLog.length - 1 && " → "}
            </span>
          ))}
        </div>

        <div className="endGame_pathPlayed_describ" aria-live="polite">
          {selectedMapChapter !== null &&
            selectedPassageIndexes.length === 0 && (
              <p>Chapitre {selectedMapChapter} - Non découvert</p>
            )}

          {selectedPassageIndexes.map((index) => (
            <p key={index}>
              Chapitre {mapPassageLog[index]} : {passages[index].title}
              {" - État : "}
              {passages[index].state === "normal"
                ? "Lucide"
                : passages[index].version === "normal"
                  ? "Folie (texte normal par défaut)"
                  : "Folie"}
            </p>
          ))}
        </div>
      </div>

      <p className="introProgress_text" id="tree-progress-intro">
        Faites défiler la carte horizontalement et verticalement pour
        l'explorer.
      </p>

      <div
        className="graph"
        role="region"
        aria-label="Carte des chapitres"
        aria-describedby="tree-progress-intro"
        tabIndex={0}
      >
        <svg
          className="graph-svg"
          width={layout.width}
          height={layout.height}
          role="group"
          aria-label="Carte interactive des chapitres et de la progression de lecture"
        >
          <defs>
            <marker
              id="tree-arrow"
              viewBox="0 0 10 10"
              refX="5"
              refY="4"
              markerWidth="9"
              markerHeight="9"
              markerUnits="userSpaceOnUse"
              orient="auto"
            >
              <path d="M 0 0 L 10 5 L 0 10 Z" fill="context-stroke" />
            </marker>
          </defs>

          {orderedConnections.map((edge) => {
            const from = nodesByKey.get(edge.from);
            const to = nodesByKey.get(edge.to);

            // masquer les liens vers les pastilles dont le chapitre source n'a pas encore été parcouru
            if (
              to.type === "jump" &&
              !visitedChapterIds.has(to.sourceChapterId)
            ) {
              return null;
            }

            const state = playedConnections.get(edge.id);
            const isPlayed = Boolean(state);

            // départ à droite du chapitre source
            const startX = from.x + from.width + 1;
            const startY = from.y + from.height / 2;

            // arrivée à gauche du chapitre cible
            const endX = to.x - (isPlayed ? 4 : 1);
            const endY = to.y + to.height / 2;

            return (
              <path
                key={edge.id}
                d={edgePath(startX, startY, endX, endY)}
                className={isPlayed ? `edge edge-${state}` : "edge"}
                markerEnd={isPlayed ? "url(#tree-arrow)" : undefined}
              />
            );
          })}

          {layout.nodes.map((node) => {
            const { chapter, x, y } = node;

            // pastille de renvoi vers un chapitre dessiné ailleurs
            if (node.type === "jump") {
              // afficher le renvoi uniquement si son chapitre source a été parcouru
              if (!visitedChapterIds.has(node.sourceChapterId)) {
                return null;
              }

              return (
                <g
                  key={node.key}
                  className={`chapterMapCard jumpMapCard ${
                    selectedJumpKey === node.key ? "selected" : ""
                  }`}
                  aria-hidden="true"
                  onClick={() => {
                    setSelectedPassage(null);
                    setSelectedMapChapter(chapter.number);
                    setSelectedJumpKey(node.key);
                  }}
                >
                  <rect
                    x={x}
                    y={y}
                    width={node.width}
                    height={node.height}
                    rx={node.height / 2}
                    className={`chapterCard jumpCard ${getNodeClass(chapter)}`}
                  />

                  <text
                    x={x + node.width / 2}
                    y={y + node.height / 2 + 4}
                    textAnchor="middle"
                    className="jumpLabel"
                  >
                    {`${node.isBack ? "↩" : "→"} ${chapter.number}`}
                  </text>

                  <title>
                    {`Renvoi vers le chapitre ${chapter.number} : ${chapter.title}`}
                  </title>
                </g>
              );
            }

            const versions = readVersionsByChapter.get(chapter.number);

            const normalRead = versions?.has("normal") ?? false;
            const insaneRead = versions?.has("insane") ?? false;

            const normalAvailable = Boolean(chapter.text_normal?.trim());
            const insaneAvailable = Boolean(chapter.text_insane?.trim());
            const chapterVisited = versions !== undefined;

            return (
              <g
                key={node.key}
                className={`chapterMapCard ${
                  selectedMapChapter === chapter.number ? "selected" : ""
                }`}
                role="button"
                tabIndex={0}
                aria-label={`Afficher les passages du chapitre ${chapter.number}`}
                aria-pressed={selectedMapChapter === chapter.number}
                onClick={() => {
                  setSelectedPassage(null);
                  setSelectedMapChapter(chapter.number);
                  setSelectedJumpKey(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setSelectedPassage(null);
                    setSelectedMapChapter(chapter.number);
                    setSelectedJumpKey(null);
                  }
                }}
              >
                <rect
                  x={x}
                  y={y}
                  width={node.width}
                  height={node.height}
                  rx="7"
                  className={`chapterCard ${getNodeClass(chapter)}`}
                />

                <text
                  x={x + node.width / 2}
                  y={y + 19}
                  textAnchor="middle"
                  className="number"
                >
                  {`Chapitre ${chapter.number}${chapterVisited && chapter.gives_fragment ? " ★ " : ""}`}
                </text>

                {/* Surlignement version lue en Lucide */}
                {normalRead && normalAvailable && (
                  <rect
                    x={insaneAvailable ? x + 6 : x + 31}
                    y={y + 29}
                    width={52}
                    height={15}
                    rx="4"
                    className="version-highlight-normal"
                  />
                )}

                {/* Surlignement version lue en Folie */}
                {insaneRead && insaneAvailable && (
                  <rect
                    x={normalAvailable ? x + 62 : x + 35}
                    y={y + 29}
                    width={44}
                    height={15}
                    rx="4"
                    className="version-highlight-insane"
                  />
                )}

                {chapterVisited && normalAvailable && (
                  <text
                    x={insaneAvailable ? x + 8 : x + node.width / 2}
                    y={y + 40}
                    textAnchor={insaneAvailable ? "start" : "middle"}
                    className={
                      normalRead ? "version version-normal" : "version"
                    }
                  >
                    {normalRead ? "✓" : "○"} Lucide
                  </text>
                )}

                {chapterVisited && insaneAvailable && (
                  <text
                    x={normalAvailable ? x + 65 : x + node.width / 2}
                    y={y + 40}
                    textAnchor={normalAvailable ? "start" : "middle"}
                    className={
                      insaneRead ? "version version-insane" : "version"
                    }
                  >
                    {insaneRead ? "✓" : "○"} Folie
                  </text>
                )}

                <title>
                  {`Chapitre ${chapter.number}. Lucide : ${
                    normalAvailable
                      ? normalRead
                        ? "lue"
                        : "non lue"
                      : "indisponible"
                  }. Folie : ${
                    insaneAvailable
                      ? insaneRead
                        ? "lue"
                        : "non lue"
                      : "indisponible"
                  }. ${
                    chapter.gives_fragment
                      ? "Ce chapitre donne un fragment."
                      : ""
                  }`}
                </title>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="legend">
        <p>Légende :</p>
        <ul>
          <li>Gris : chapitre non parcouru</li>
          <li>Vert : chapitre parcouru en état Lucide</li>
          <li>Violet : chapitre parcouru en état de Folie</li>
          <li>✓ et ○ : version lue et version disponible mais non lue </li>
          <li>Deux surlignements : les deux versions lues</li>
          <li>Trait gris : passage possible</li>
          <li>Trait coloré avec flèche : passage parcouru</li>
          <li>
            Pastille en pointillés (↩ 2, → 6) : renvoi vers le chapitre indiqué,
            dessiné ailleurs sur la carte
          </li>
          <li>★ : chapitre donnant un fragment</li>
        </ul>
      </div>
    </section>
  );
}

export default TreeProgressChapters;
