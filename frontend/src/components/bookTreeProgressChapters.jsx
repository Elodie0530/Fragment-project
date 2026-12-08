import { useEffect, useRef, useState } from "react";

function TreeProgressChapters({
  chapters = [],
  visitLog = [],
  mapPassageLog = [],
}) {
  const [selectedPassage, setSelectedPassage] = useState(null);
  const [selectedMapChapter, setSelectedMapChapter] = useState(null);

  const endGamePathPlayedRef = useRef(null);

  useEffect(() => {
    if (selectedPassage === null && selectedMapChapter === null) return;

    const handleClickOutside = (event) => {
      if (!endGamePathPlayedRef.current?.contains(event.target)) {
        setSelectedPassage(null);
        setSelectedMapChapter(null);
      }
    };

    document.addEventListener("pointerdown", handleClickOutside);

    return () => {
      document.removeEventListener("pointerdown", handleClickOutside);
    };
  }, [selectedPassage, selectedMapChapter]);

  if (chapters.length === 0) {
    return <p>Aucun chapitre à afficher.</p>;
  }

  // références des chapitres par identifiant technique et numéro visible
  const chaptersById = new Map(
    chapters.map((chapter) => [chapter.id, chapter]),
  );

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

  // construction des passages possibles entre les chapitres sur la carte
  const chapterConnections = [];
  const chapterConnectionIds = new Set();
  const nextChapterIdsByChapter = new Map();
  const previousChapterIdsByChapter = new Map();

  chapters.forEach((chapter) => {
    const next = [];

    (chapter.actions ?? []).forEach(({ end_id }) => {
      const target = chaptersById.get(end_id);

      // l'identifiant 1 signale la fin de partie
      if (!target || end_id === 1) return;

      const edgeId = `${chapter.id}-${target.id}`;

      if (!chapterConnectionIds.has(edgeId)) {
        chapterConnections.push({
          id: edgeId,
          from: chapter.id,
          to: target.id,
        });

        chapterConnectionIds.add(edgeId);
      }

      next.push(target.id);

      if (!previousChapterIdsByChapter.has(target.id)) {
        previousChapterIdsByChapter.set(target.id, []);
      }

      previousChapterIdsByChapter.get(target.id).push(chapter.id);
    });

    nextChapterIdsByChapter.set(chapter.id, next);
  });

  // calcul des distances depuis le chapitre de départ
  const start = chapters.find((chapter) => chapter.is_first);
  const chapterLevels = new Map();
  const queue = [];

  if (start) {
    chapterLevels.set(start.id, 0);
    queue.push(start.id);
  }

  let queueIndex = 0;

  while (queueIndex < queue.length) {
    const chapterId = queue[queueIndex++];
    const level = chapterLevels.get(chapterId);

    (nextChapterIdsByChapter.get(chapterId) ?? []).forEach((nextId) => {
      if (chapterLevels.has(nextId)) return;

      chapterLevels.set(nextId, level + 1);
      queue.push(nextId);
    });
  }

  const maxLevel = Math.max(0, ...chapterLevels.values());

  chapters.forEach((chapter) => {
    if (!chapterLevels.has(chapter.id)) {
      chapterLevels.set(chapter.id, maxLevel + 1);
    }
  });

  // regroupement par niveau
  const chapterLayers = new Map();

  chapters.forEach((chapter) => {
    const level = chapterLevels.get(chapter.id);

    if (!chapterLayers.has(level)) {
      chapterLayers.set(level, []);
    }

    chapterLayers.get(level).push(chapter);
  });

  // dimensions des nœuds
  const nodeWidth = 112;
  const nodeHeight = 58;
  const gapX = 105;
  const gapY = 28;
  const padding = 40;

  const fountainChapterId = 2;

  // ordonner les chapitres selon leurs liens pour rapprocher les nœuds qui communiquent.
  for (let iteration = 0; iteration < 6; iteration++) {
    for (let level = 1; level <= maxLevel + 1; level++) {
      const previous = chapterLayers.get(level - 1) ?? [];
      const current = chapterLayers.get(level) ?? [];

      const previousOrder = new Map(
        previous.map((chapter, index) => [chapter.id, index]),
      );

      const getParentPosition = (chapter) => {
        const positions = (previousChapterIdsByChapter.get(chapter.id) ?? [])
          .map((id) => previousOrder.get(id))
          .filter((position) => position !== undefined);

        if (!positions.length) return Infinity;

        return (
          positions.reduce((sum, value) => sum + value, 0) / positions.length
        );
      };

      current.sort(
        (a, b) =>
          getParentPosition(a) - getParentPosition(b) || a.number - b.number,
      );
    }

    for (let level = maxLevel; level >= 0; level--) {
      const next = chapterLayers.get(level + 1) ?? [];
      const current = chapterLayers.get(level) ?? [];

      const nextOrder = new Map(
        next.map((chapter, index) => [chapter.id, index]),
      );

      const getChildPosition = (chapter) => {
        const positions = (nextChapterIdsByChapter.get(chapter.id) ?? [])
          .map((id) => nextOrder.get(id))
          .filter((position) => position !== undefined);

        if (!positions.length) return Infinity;

        return (
          positions.reduce((sum, value) => sum + value, 0) / positions.length
        );
      };

      current.sort(
        (a, b) =>
          getChildPosition(a) - getChildPosition(b) || a.number - b.number,
      );
    }
  }

  // la fontaine est positionnée au centre de sa couche.
  chapterLayers.forEach((layer) => {
    const index = layer.findIndex(
      (chapter) => chapter.id === fountainChapterId,
    );

    if (index === -1) return;

    const [fountain] = layer.splice(index, 1);
    layer.splice(Math.floor(layer.length / 2), 0, fountain);
  });

  // positionnement des nœuds
  const chapterNodes = [];
  const chapterNodesById = new Map();

  // niveaux triés pour positionner les chapitres de gauche à droite
  const sortedLevels = [...chapterLayers.keys()].sort((a, b) => a - b);

  sortedLevels.forEach((level) => {
    const layer = chapterLayers.get(level);

    layer.forEach((chapter, index) => {
      let x = padding + level * (nodeWidth + gapX);
      let y = padding + index * (nodeHeight + gapY);

      // la place de la fontaine sert de repère vertical.
      if (chapter.id === fountainChapterId) {
        y = padding + ((layer.length - 1) * (nodeHeight + gapY)) / 2;
      }

      const node = { chapter, x, y };

      chapterNodes.push(node);
      chapterNodesById.set(chapter.id, node);
    });
  });

  // calcul des connexions de retour
  const returnLaneByEdgeId = new Map();

  const returnConnections = chapterConnections
    .map((connection) => {
      const from = chapterNodesById.get(connection.from);
      const to = chapterNodesById.get(connection.to);

      if (!from || !to) return null;

      // une connexion est un retour si sa destination est située à gauche.
      if (to.x >= from.x + nodeWidth) return null;

      const horizontalDistance = from.x - (to.x + nodeWidth);

      return {
        ...connection,
        from,
        to,
        horizontalDistance,
      };
    })
    .filter(Boolean);

  // un retour court reste près des chapitres concernés.
  // un retour long passe sous la carte, sur une voie individuelle.
  const localReturnLimit = nodeWidth + gapX * 1.5;

  const longReturnConnections = returnConnections
    .filter((connection) => connection.horizontalDistance > localReturnLimit)
    .sort((a, b) => {
      const aY = a.from.y + a.to.y;
      const bY = b.from.y + b.to.y;
      return aY - bY;
    });

  // position de départ des voies longues : sous tous les chapitres.
  const maxNodeBottom = Math.max(
    ...chapterNodes.map((node) => node.y + nodeHeight),
  );

  const returnLaneStartY = maxNodeBottom + 35;
  const returnLaneSpacing = 18;

  longReturnConnections.forEach((connection, index) => {
    returnLaneByEdgeId.set(connection.id, {
      type: "long",
      laneY: returnLaneStartY + index * returnLaneSpacing,
    });
  });

  // les retours courts n'ont pas besoin de voie extérieure.
  returnConnections.forEach((connection) => {
    if (!returnLaneByEdgeId.has(connection.id)) {
      returnLaneByEdgeId.set(connection.id, {
        type: "local",
      });
    }
  });

  // dimensions de la carte, en tenant compte des retours longs.
  const maxLayerLevel = Math.max(...sortedLevels);

  const width = padding * 2 + (maxLayerLevel + 1) * (nodeWidth + gapX) - gapX;

  const height = Math.max(
    maxNodeBottom + padding,
    longReturnConnections.length > 0
      ? returnLaneStartY +
          (longReturnConnections.length - 1) * returnLaneSpacing +
          padding
      : 0,
  );

  // identification des passages réellement parcourus
  const playedConnections = new Map();

  for (let index = 1; index < mapPassageLog.length; index += 1) {
    const previousChapterNumber = mapPassageLog[index - 1];
    const currentChapterNumber = mapPassageLog[index];

    const previousChapter = chaptersByNumber.get(previousChapterNumber);
    const currentChapter = chaptersByNumber.get(currentChapterNumber);

    if (!previousChapter || !currentChapter) continue;

    const edgeId = `${previousChapter.id}-${currentChapter.id}`;

    if (!chapterConnectionIds.has(edgeId)) continue;

    const state = passages[index - 1].state;
    playedConnections.set(edgeId, state);
  }

  // les passages parcourus sont dessinés au-dessus des autres
  const orderedConnections = [...chapterConnections].sort(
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
          width={width}
          height={height}
          role="group"
          aria-label="Carte interactive des chapitres et de la progression de lecture"
        >
          <defs>
            <marker
              id="tree-arrow"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="9"
              markerHeight="9"
              markerUnits="userSpaceOnUse"
              orient="auto"
            >
              <path d="M 0 0 L 10 5 L 0 10 Z" fill="context-stroke" />
            </marker>
          </defs>

          {orderedConnections.map((edge) => {
            const from = chapterNodesById.get(edge.from);
            const to = chapterNodesById.get(edge.to);

            if (!from || !to) return null;

            const state = playedConnections.get(edge.id);
            const isPlayed = Boolean(state);

            const startX = from.x + nodeWidth;
            const startY = from.y + nodeHeight / 2;
            const endX = to.x;
            const endY = to.y + nodeHeight / 2;

            let path;

            if (endX >= startX) {
              // connexion vers l'avant : courbe de Bézier existante.
              const curve = Math.max(25, (endX - startX) * 0.4);

              path = `
    M ${startX} ${startY}
    C ${startX + curve} ${startY},
      ${endX - curve} ${endY},
      ${endX} ${endY}
  `;
            } else {
              const returnLane = returnLaneByEdgeId.get(edge.id);

              if (returnLane?.type === "local") {
                // petit retour : courbe locale sous les deux chapitres.
                const curve = Math.max(30, (startX - endX) * 0.4);
                const localY = Math.max(startY, endY) + 15;

                path = `
      M ${startX} ${startY}
      C ${startX - curve} ${localY},
        ${endX + curve} ${localY},
        ${endX} ${endY}
    `;
              } else {
                // grand retour : voie individuelle sous la carte.
                const laneY = returnLane.laneY;
                const radius = 8;

                path = `
      M ${startX} ${startY}
      L ${startX} ${laneY - radius}
      Q ${startX} ${laneY}, ${startX - radius} ${laneY}
      L ${endX + radius} ${laneY}
      Q ${endX} ${laneY}, ${endX} ${laneY - radius}
      L ${endX} ${endY}
    `;
              }
            }
            return (
              <path
                key={edge.id}
                d={path}
                className={isPlayed ? `edge edge-${state}` : "edge"}
                markerEnd={isPlayed ? "url(#tree-arrow)" : undefined}
              />
            );
          })}
          {chapterNodes.map(({ chapter, x, y }) => {
            const versions = readVersionsByChapter.get(chapter.number);

            const normalRead = versions?.has("normal") ?? false;
            const insaneRead = versions?.has("insane") ?? false;

            const normalAvailable = Boolean(chapter.text_normal?.trim());
            const insaneAvailable = Boolean(chapter.text_insane?.trim());
            const chapterVisited = versions !== undefined;
            const insaneStateVisited = chaptersVisitedStateInsane.has(
              chapter.number,
            );

            let nodeClass = "";

            if (normalRead && insaneRead) {
              nodeClass = "chapterCard-both";
            } else if (insaneStateVisited || insaneRead) {
              nodeClass = "chapterCard-insane";
            } else if (normalRead) {
              nodeClass = "chapterCard-normal";
            }

            return (
              <g
                key={chapter.id}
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
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setSelectedPassage(null);
                    setSelectedMapChapter(chapter.number);
                  }
                }}
              >
                <rect
                  x={x}
                  y={y}
                  width={nodeWidth}
                  height={nodeHeight}
                  rx="7"
                  className={`chapterCard ${nodeClass}`}
                />

                <text
                  x={x + nodeWidth / 2}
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
                    x={insaneAvailable ? x + 8 : x + nodeWidth / 2}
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
                    x={normalAvailable ? x + 65 : x + nodeWidth / 2}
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
          <li>★ : chapitre donnant un fragment</li>
        </ul>
      </div>
    </section>
  );
}

export default TreeProgressChapters;
