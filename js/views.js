// Declarative lesson visuals. Every step carries a plain-object `view` spec;
// this module turns it into DOM and diffs the new tree into the old one.
// Node-safe: exporting VIEW_KINDS does not touch the DOM.

export const VIEW_KINDS = [
  'states', 'timeline', 'addr', 'pagetable', 'frames', 'memmap', 'freelist',
  'interleave', 'lock', 'buffer', 'waitgraph', 'path', 'fsblocks', 'layers',
  'steps', 'kv', 'annotation', 'cost',
];

const SVG_NS = 'http://www.w3.org/2000/svg';

function append(node, children) {
  for (const child of children) {
    if (child == null || child === false || child === true) continue;
    if (Array.isArray(child)) append(node, child);
    else if (child instanceof Node) node.appendChild(child);
    else node.appendChild(document.createTextNode(String(child)));
  }
}

function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value == null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else node.setAttribute(key, value === true ? '' : String(value));
    }
  }
  append(node, children);
  return node;
}

function svg(tag, attrs, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value != null) node.setAttribute(key, String(value));
    }
  }
  append(node, children);
  return node;
}

function pill(text, tone = '') {
  return el('span', { class: `chip ${tone ? `tone-${tone}` : ''}`.trim() }, text);
}

function caption(spec) {
  if (!spec.caption) return null;
  return el('p', { class: 'view-cap' }, spec.caption);
}

function viewResult(result) {
  if (!result) return null;
  return el('div', { class: `view-result tone-${result.tone || 'neutral'}` }, result.text);
}

// ── Individual view builders ────────────────────────────────────────────────

function buildSteps(spec) {
  const items = spec.items || [];
  return el('div', { class: 'steps-view' },
    el('div', { class: 'v-steps' },
      items.map((item, index) => el('div', {
        class: `v-step is-${item.state || 'active'}`,
        'data-morph-key': `step-${index}`,
      },
        el('span', { class: 'v-step-no', 'aria-hidden': 'true' }, String(index + 1).padStart(2, '0')),
        el('div', { class: 'v-step-body' },
          el('div', { class: 'v-step-head' },
            el('strong', null, item.title),
            item.tag ? el('span', { class: 'v-step-tag' }, item.tag) : null,
          ),
          el('p', null, item.text),
        ),
        el('span', { class: 'v-step-dot', 'aria-hidden': 'true' }),
      )),
    ),
    caption(spec),
  );
}

function buildKv(spec) {
  return el('div', { class: 'kv-view' },
    el('div', { class: 'kv-list' },
      (spec.rows || []).map((row, index) => el('div', {
        class: `kv-row tone-${row.tone || 'neutral'}`,
        'data-morph-key': `kv-${index}`,
      },
        el('div', { class: 'kv-key' }, row.k),
        el('div', { class: 'kv-val' },
          el('div', { class: 'kv-v' }, row.v),
          row.note ? el('div', { class: 'kv-note' }, row.note) : null,
        ),
      )),
    ),
    caption(spec),
  );
}

function buildLayers(spec) {
  const wrap = el('div', { class: 'layers-view' });
  if (spec.split) {
    const column = (side, sideName) => el('div', { class: `layer-col tone-${side.tone || 'neutral'}` },
      el('div', { class: 'layer-col-head' },
        el('span', { class: 'eyebrow' }, side.kicker || sideName),
        el('h3', null, side.title),
      ),
      el('div', { class: 'layer-col-items' },
        (side.items || []).map((item, index) => el('div', {
          class: `split-item ${item.tone ? `tone-${item.tone}` : ''}`.trim(),
          'data-morph-key': `split-${index}`,
        },
          el('span', { class: 'split-label' }, item.label),
          el('span', { class: 'split-detail' }, item.detail),
        )),
      ),
    );
    wrap.appendChild(el('div', { class: 'layer-split' },
      column(spec.split.left, 'Left'),
      column(spec.split.right, 'Right'),
    ));
  }
  if (spec.layers) {
    wrap.appendChild(el('div', { class: 'layer-stack' },
      spec.layers.map((layer, index) => el('div', {
        class: `layer-box tone-${layer.tone || 'neutral'}`,
        'data-morph-key': `layer-${index}`,
      },
        el('div', { class: 'layer-box-main' },
          el('strong', { class: 'layer-box-label' }, layer.label),
          el('p', { class: 'layer-box-detail' }, layer.detail),
        ),
        layer.tags && layer.tags.length
          ? el('div', { class: 'layer-tags' }, layer.tags.map((tag) => el('span', { class: 'mono-chip' }, tag)))
          : null,
      )),
    ));
  }
  wrap.appendChild(caption(spec));
  return wrap;
}

function buildPath(spec) {
  const nodes = spec.nodes || [];
  const flow = [];
  nodes.forEach((node, index) => {
    flow.push(el('div', {
      class: `path-node is-${node.state || 'pending'}`,
      'data-morph-key': `path-${index}`,
    },
      el('div', { class: 'path-node-top' },
        el('span', { class: 'path-no' }, String(index + 1).padStart(2, '0')),
        node.badge ? el('span', { class: 'path-badge' }, node.badge) : null,
      ),
      el('strong', { class: 'path-label' }, node.label),
      el('p', { class: 'path-detail' }, node.detail),
    ));
    if (index < nodes.length - 1) flow.push(el('span', { class: 'path-arrow', 'aria-hidden': 'true' }, '→'));
  });
  return el('div', { class: 'path-view' },
    el('div', { class: 'path-flow' }, flow),
    spec.callouts && spec.callouts.length
      ? el('div', { class: 'path-callouts' },
          spec.callouts.map((callout) => el('div', { class: `mini-callout tone-${callout.tone || 'neutral'}` },
            el('span', { class: 'eyebrow' }, callout.label),
            el('p', null, callout.text),
          )))
      : null,
    caption(spec),
  );
}

function buildAnnotation(spec) {
  const lines = spec.lines || [];
  return el('div', { class: 'annotation-view' },
    spec.title ? el('div', { class: 'anno-title' }, spec.title) : null,
    el('div', { class: 'anno-code' },
      lines.map((line, index) => el('div', {
        class: `code-line is-${line.state || 'normal'}`,
        'data-morph-key': `line-${index}`,
      },
        el('span', { class: 'code-no', 'aria-hidden': 'true' }, String(index + 1).padStart(2, '0')),
        el('code', null, line.text || ' '),
        line.note ? el('span', { class: 'code-note' }, line.note) : null,
      )),
    ),
    spec.annotations && spec.annotations.length
      ? el('div', { class: 'anno-notes' },
          spec.annotations.map((note) => el('div', { class: `mini-callout tone-${note.tone || 'neutral'}` },
            el('span', { class: 'eyebrow' }, note.label),
            el('p', null, note.text),
          )))
      : null,
    caption(spec),
  );
}

function buildCost(spec) {
  return el('div', { class: 'cost-view' },
    el('div', { class: 'cost-list' },
      (spec.items || []).map((item, index) => {
        const pct = Math.max(3, Math.min(100, Number(item.pct) || 0));
        return el('div', {
          class: `cost-item tone-${item.tone || 'accent'}`,
          'data-morph-key': `cost-${index}`,
        },
          el('div', { class: 'cost-head' },
            el('span', { class: 'cost-label' }, item.label),
            el('span', { class: 'cost-value' }, item.value),
          ),
          el('div', { class: 'cost-track' },
            el('span', { class: 'cost-bar', style: { width: `${pct}%` } }),
          ),
          item.note ? el('p', { class: 'cost-note' }, item.note) : null,
        );
      }),
    ),
    caption(spec),
  );
}

function buildStates(spec) {
  return el('div', { class: 'states-view' },
    el('div', { class: 'state-nodes' },
      (spec.nodes || []).map((node) => el('div', {
        class: `state-node is-${node.state || 'idle'}`,
        'data-morph-key': `state-${node.id}`,
      },
        el('span', { class: 'state-kicker' }, node.id),
        el('strong', null, node.label),
        el('p', null, node.detail),
      )),
    ),
    spec.transitions && spec.transitions.length
      ? el('div', { class: 'state-transitions' },
          spec.transitions.map((tr, index) => el('div', {
            class: `state-transition is-${tr.state || 'normal'}`,
            'data-morph-key': `tr-${index}`,
          },
            el('span', { class: 'state-edge' }, `${tr.from} → ${tr.to}`),
            el('span', { class: 'state-edge-label' }, tr.label),
          )),
        )
      : null,
    caption(spec),
  );
}

function buildTimeline(spec) {
  const lanes = spec.lanes || [];
  const ticks = spec.ticks || [];
  const max = Math.max(1, spec.max || ticks[ticks.length - 1] || 1);
  const pct = (value) => `${(value / max) * 100}%`;
  const markers = spec.markers || [];
  const axis = el('div', { class: 'tl-row tl-axis' },
    el('span', { class: 'tl-lane-label', 'aria-hidden': 'true' }, ''),
    el('div', { class: 'tl-track' },
      ticks.map((tick, index) => el('span', {
        class: `tl-tick${index === 0 ? ' is-first' : ''}${index === ticks.length - 1 ? ' is-last' : ''}`,
        style: { left: pct(tick) },
      }, String(tick))),
    ),
  );
  const laneRows = lanes.map((lane, laneIndex) => el('div', { class: 'tl-row', 'data-morph-key': `lane-${laneIndex}` },
    el('span', { class: 'tl-lane-label' }, lane.label),
    el('div', { class: 'tl-track' },
      markers.map((marker) => el('span', { class: 'tl-marker', style: { left: pct(marker.at) }, 'aria-hidden': 'true' })),
      (lane.segments || []).map((seg, segIndex) => {
        const widthRatio = (seg.end - seg.start) / max;
        const showLabel = seg.label && widthRatio >= 0.055;
        return el('span', {
          class: `tl-seg tone-${seg.tone || 'accent'}`,
          style: { left: pct(seg.start), width: pct(seg.end - seg.start) },
          title: `${lane.label}: ${seg.label || 'running'} (${seg.start}–${seg.end})`,
          'data-morph-key': `seg-${segIndex}`,
        }, showLabel ? el('span', { class: 'tl-seg-label' }, seg.label) : null);
      }),
    ),
  ));
  return el('div', { class: 'timeline-view' },
    el('div', { class: 'timeline-frame' }, axis, laneRows),
    markers.length
      ? el('div', { class: 'tl-marker-list' },
          markers.map((marker) => el('span', { class: 'tl-marker-note' },
            el('span', { class: 'mono-chip' }, `t=${marker.at}`),
            el('span', null, marker.label),
          )),
        )
      : null,
    caption(spec),
  );
}

function buildAddr(spec) {
  const fields = spec.fields || [];
  return el('div', { class: 'addr-view' },
    spec.bits ? el('div', { class: 'addr-total' }, el('span', { class: 'eyebrow' }, `${spec.bits}-bit address`)) : null,
    el('div', { class: 'addr-fields', role: 'presentation' },
      fields.map((field, index) => el('div', {
        class: `addr-field tone-${field.tone || 'neutral'}`,
        style: { flexGrow: field.bits },
        'data-morph-key': `field-${index}`,
      },
        el('span', { class: 'addr-field-label' }, field.label),
        el('span', { class: 'addr-field-bits' }, `${field.bits} bits`),
      )),
    ),
    spec.example
      ? el('div', { class: 'addr-example' },
          spec.example.chips && spec.example.chips.length
            ? el('div', { class: 'addr-chips' },
                spec.example.chips.map((chip, index) => [
                  el('span', {
                    class: `addr-chip tone-${chip.tone || 'neutral'}`,
                    'data-morph-key': `chip-${index}`,
                  },
                    el('span', { class: 'addr-chip-label' }, chip.label),
                    el('span', { class: 'addr-chip-value' }, chip.value),
                  ),
                  index < spec.example.chips.length - 1 ? el('span', { class: 'addr-chip-arrow', 'aria-hidden': 'true' }, '→') : null,
                ]),
              )
            : null,
          spec.example.formula ? el('div', { class: 'addr-formula' }, spec.example.formula) : null,
        )
      : null,
    caption(spec),
  );
}

function buildPagetable(spec) {
  const wrap = el('div', { class: 'pt-view' });
  if (spec.tlb) {
    const lookup = spec.tlb.lookup;
    wrap.appendChild(el('div', { class: 'pt-panel tlb-panel' },
      el('div', { class: 'pt-panel-head' },
        el('span', { class: 'eyebrow' }, 'TLB'),
        lookup
          ? el('span', { class: `pt-lookup is-${lookup.result}` },
              `lookup VPN ${lookup.vpn} → `,
              el('strong', null, lookup.result === 'hit' ? 'HIT' : 'MISS'),
              lookup.pfn ? ` · PFN ${lookup.pfn}` : '',
            )
          : null,
      ),
      el('div', { class: 'tlb-entries' },
        (spec.tlb.entries || []).map((entry) => el('div', {
          class: `tlb-entry is-${entry.state || 'normal'}`,
          'data-morph-key': `tlb-${entry.vpn}`,
        },
          el('span', { class: 'tlb-vpn' }, entry.vpn),
          el('span', { class: 'tlb-arrow', 'aria-hidden': 'true' }, '→'),
          el('span', { class: 'tlb-pfn' }, entry.pfn),
          entry.state === 'hit' ? el('span', { class: 'tlb-hit-flag' }, 'hit') : null,
        )),
      ),
    ));
  }
  if (spec.levels && spec.levels.length) {
    wrap.appendChild(el('div', { class: 'pt-levels' },
      spec.levels.map((level, index) => el('div', {
        class: `pt-level is-${level.state || 'normal'}`,
        'data-morph-key': `level-${index}`,
      },
        el('div', { class: 'pt-level-top' },
          el('span', { class: 'pt-level-no' }, String(index + 1).padStart(2, '0')),
          el('span', { class: 'pt-level-label' }, level.label),
        ),
        el('strong', { class: 'pt-level-value' }, level.value),
        level.note ? el('span', { class: 'pt-level-note' }, level.note) : null,
      )),
    ));
  }
  if (spec.rows && spec.rows.length) {
    wrap.appendChild(el('div', { class: 'pt-table', role: 'table', 'aria-label': 'Page table entries' },
      el('div', { class: 'pt-tr pt-th', role: 'row' },
        el('span', { role: 'columnheader' }, 'VPN'),
        el('span', { role: 'columnheader' }, 'PFN'),
        el('span', { role: 'columnheader' }, 'flags'),
      ),
      spec.rows.map((row, index) => el('div', {
        class: `pt-tr is-${row.state || 'normal'}`,
        role: 'row',
        'data-morph-key': `row-${row.vpn}`,
      },
        el('span', { class: 'pt-vpn', role: 'cell' }, row.vpn),
        el('span', { class: 'pt-pfn', role: 'cell' }, row.pfn),
        el('span', { class: 'pt-flags', role: 'cell' }, (row.flags || []).map((flag) => el('span', { class: 'flag-chip' }, flag))),
      )),
    ));
  }
  const result = viewResult(spec.result);
  if (result) wrap.appendChild(result);
  append(wrap, [caption(spec)]);
  return wrap;
}

function normalizeSlot(slot) {
  if (slot && typeof slot === 'object') return slot;
  return { page: slot == null ? null : String(slot) };
}

function frameSlots(frames) {
  return el('div', { class: 'frame-slots' },
    (frames || []).map((raw, index) => {
      const slot = normalizeSlot(raw);
      const page = slot.page == null || slot.page === '' ? '—' : String(slot.page);
      return el('div', {
        class: `frame-slot is-${slot.state || 'normal'}`,
        'data-morph-key': `slot-${index}`,
      },
        el('span', { class: 'slot-index' }, `frame ${index}`),
        el('span', { class: 'slot-page' }, page),
        slot.badge ? el('span', { class: 'slot-badge' }, slot.badge) : null,
      );
    }),
  );
}

function buildFrames(spec) {
  const wrap = el('div', { class: 'frames-view' });
  if (spec.groups && spec.groups.length) {
    wrap.appendChild(el('div', { class: 'frame-groups' },
      spec.groups.map((group, index) => el('div', {
        class: `frame-group tone-${group.tone || 'neutral'}`,
        'data-morph-key': `group-${index}`,
      },
        el('div', { class: 'frame-group-head' },
          el('span', { class: 'frame-group-label' }, group.label),
          group.meta ? el('span', { class: 'frame-group-meta' }, group.meta) : null,
        ),
        frameSlots(group.frames),
        group.note ? el('p', { class: 'frame-group-note' }, group.note) : null,
      )),
    ));
  } else {
    if (spec.access) {
      const access = spec.access;
      wrap.appendChild(el('div', { class: `access-banner is-${access.result || 'miss'}` },
        el('span', { class: 'eyebrow' }, 'access'),
        el('span', { class: 'access-page' }, `page ${access.page}`),
        el('span', { class: 'access-verdict' }, access.result === 'hit' ? 'HIT' : 'MISS'),
        access.evicted ? el('span', { class: 'access-evicted' }, `evict page ${access.evicted}`) : null,
      ));
    }
    wrap.appendChild(frameSlots(spec.frames));
    if ((spec.queue && spec.queue.length) || spec.counters) {
      wrap.appendChild(el('div', { class: 'frame-foot' },
        spec.queue && spec.queue.length
          ? el('div', { class: 'frame-queue' }, spec.queue.map((entry) => el('span', { class: 'chip' }, entry)))
          : null,
        spec.counters
          ? el('div', { class: 'frame-counters' },
              spec.counters.faults != null ? el('span', { class: 'counter-chip is-bad' }, `faults ${spec.counters.faults}`) : null,
              spec.counters.hits != null ? el('span', { class: 'counter-chip is-good' }, `hits ${spec.counters.hits}`) : null,
              spec.counters.accesses != null ? el('span', { class: 'counter-chip' }, `accesses ${spec.counters.accesses}`) : null,
            )
          : null,
      ));
    }
  }
  wrap.appendChild(caption(spec));
  return wrap;
}

function buildMemmap(spec) {
  return el('div', { class: 'memmap-view' },
    el('div', { class: 'memmap-stack' },
      (spec.regions || []).map((region, index) => el('div', {
        class: `mem-region tone-${region.tone || 'data'}`,
        style: { minHeight: `${Math.round(40 + Math.min(2, region.size || 1) * 8)}px` },
        'data-morph-key': `region-${index}`,
      },
        el('span', { class: 'mem-region-bar', 'aria-hidden': 'true' }),
        el('div', { class: 'mem-region-main' },
          el('div', { class: 'mem-region-title' },
            el('strong', null, region.label),
            region.tag ? el('span', { class: 'mono-chip' }, region.tag) : null,
          ),
          el('span', { class: 'mem-region-detail' }, region.detail),
        ),
        region.grows ? el('span', { class: 'mem-grow' }, region.grows === 'up' ? '↑ grows up' : '↓ grows down') : null,
      )),
    ),
    caption(spec),
  );
}

function buildFreelist(spec) {
  return el('div', { class: 'freelist-view' },
    el('div', { class: 'fl-blocks' },
      (spec.blocks || []).map((block, index) => el('div', {
        class: `fl-block is-${block.state || 'used'}`,
        style: { flexGrow: Math.max(1, Math.min(6, (block.size || 32) / 24)) },
        'data-morph-key': `block-${index}`,
      },
        el('div', { class: 'fl-block-header' }, block.header || `${block.size} B · ${block.state || 'used'}`),
        el('div', { class: 'fl-block-body' },
          block.addr ? el('span', { class: 'fl-addr' }, block.addr) : null,
          el('strong', { class: 'fl-label' }, block.label || ''),
          block.size ? el('span', { class: 'fl-size' }, `${block.size} B`) : null,
        ),
      )),
    ),
    spec.links && spec.links.length
      ? el('div', { class: 'fl-links' },
          spec.links.map((link) => el('div', { class: 'fl-link' },
            el('span', { class: 'fl-link-path' }, `${link.from} → ${link.to}`),
            link.label ? el('span', { class: 'fl-link-label' }, link.label) : null,
          )),
        )
      : null,
    caption(spec),
  );
}

function buildInterleave(spec) {
  return el('div', { class: 'interleave-view' },
    el('div', { class: 'il-threads' },
      (spec.threads || []).map((thread, index) => el('div', {
        class: `il-thread tone-${thread.tone || 'a'}`,
        'data-morph-key': `thread-${index}`,
      },
        el('div', { class: 'il-thread-head' }, thread.label),
        el('ol', { class: 'il-code' },
          (thread.code || []).map((line) => el('li', null,
            el('span', { class: 'il-op' }, line.op),
            el('span', { class: 'il-detail' }, line.detail),
          )),
        ),
      )),
    ),
    el('div', { class: 'il-order-wrap' },
      el('div', { class: 'eyebrow' }, 'Observed interleaving'),
      el('div', { class: 'il-order' },
        (spec.order || []).map((entry, index) => el('div', {
          class: `il-step is-${entry.state || 'done'}`,
          'data-morph-key': `order-${index}`,
        },
          el('span', { class: 'il-step-no' }, String(index + 1)),
          el('div', { class: 'il-step-body' },
            el('span', { class: 'il-step-head' }, el('strong', null, entry.thread), ' · ', entry.op),
            el('span', { class: 'il-effect' }, entry.effect),
          ),
        )),
      ),
    ),
    el('div', { class: 'il-bottom' },
      spec.memory ? el('div', { class: `il-memory is-${spec.memory.state || 'normal'}` },
        el('span', { class: 'eyebrow' }, 'Memory'),
        el('span', { class: 'il-mem-label' }, spec.memory.label),
        el('strong', { class: 'il-mem-value' }, spec.memory.value),
      ) : null,
      spec.outcome ? el('div', { class: `il-outcome tone-${spec.outcome.tone || 'neutral'}` },
        el('span', { class: 'eyebrow' }, spec.outcome.label),
        el('p', null, spec.outcome.text),
      ) : null,
    ),
    caption(spec),
  );
}

function buildLock(spec) {
  const lockGlyph = el('span', { class: 'lock-glyph', 'aria-hidden': 'true' },
    svg('svg', { viewBox: '0 0 24 24', width: 26, height: 26 },
      svg('rect', { x: 5, y: 10.5, width: 14, height: 10, rx: 2.2, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6 }),
      svg('path', { d: 'M8 10.5V7.6a4 4 0 0 1 8 0v2.9', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round' }),
      svg('circle', { cx: 12, cy: 15.5, r: 1.4, fill: 'currentColor' }),
    ),
  );
  const queue = spec.queue || [];
  return el('div', { class: `lock-view mode-${spec.mode || 'sleep'}` },
    el('div', { class: `lock-core is-${spec.state || 'held'}` },
      lockGlyph,
      el('div', { class: 'lock-core-text' },
        el('span', { class: 'eyebrow' }, spec.mode === 'spin' ? 'Spinlock' : 'Sleeping mutex'),
        el('strong', { class: 'lock-name' }, spec.name),
      ),
      el('span', { class: 'lock-state' }, spec.state === 'free' ? 'free' : 'held'),
      el('span', { class: 'lock-mode-chip' }, spec.mode === 'spin' ? 'busy-wait' : 'wait queue'),
    ),
    el('div', { class: 'lock-grid' },
      el('div', { class: 'lock-card' },
        el('span', { class: 'eyebrow' }, 'Owner'),
        spec.owner
          ? el('div', { class: 'lock-owner' },
              el('strong', null, spec.owner.thread),
              el('p', null, spec.owner.detail),
            )
          : el('p', { class: 'lock-empty' }, 'No owner — the lock is free.'),
      ),
      el('div', { class: 'lock-card' },
        el('span', { class: 'eyebrow' }, `Wait queue · ${queue.length}`),
        queue.length
          ? el('div', { class: 'lock-queue' },
              queue.map((waiter, index) => el('div', {
                class: `queue-item is-${waiter.state || 'waiting'}`,
                'data-morph-key': `wait-${index}`,
              },
                el('strong', null, waiter.thread),
                el('span', { class: 'queue-state' }, waiter.state),
                waiter.detail ? el('span', { class: 'queue-detail' }, waiter.detail) : null,
              )),
            )
          : el('p', { class: 'lock-empty' }, 'Nobody is waiting.'),
      ),
    ),
    spec.action
      ? el('div', { class: `lock-action tone-${spec.action.tone || 'neutral'}` },
          el('span', { class: 'lock-action-thread' }, spec.action.thread),
          el('span', null, spec.action.text),
        )
      : null,
    caption(spec),
  );
}

function buildBuffer(spec) {
  const counts = spec.counts || {};
  const slots = spec.slots || [];
  return el('div', { class: 'buffer-view' },
    el('div', { class: 'buffer-head' },
      el('div', { class: 'buffer-count' },
        el('span', { class: 'eyebrow' }, 'Bounded buffer'),
        el('strong', null, `${counts.count ?? '—'} / ${spec.capacity ?? slots.length}`),
      ),
      el('div', { class: 'buffer-meta' },
        counts.in != null ? el('span', { class: 'chip' }, `in ${counts.in}`) : null,
        counts.out != null ? el('span', { class: 'chip' }, `out ${counts.out}`) : null,
        spec.head != null ? el('span', { class: 'chip' }, `head ${spec.head}`) : null,
        spec.tail != null ? el('span', { class: 'chip' }, `tail ${spec.tail}`) : null,
      ),
    ),
    el('div', { class: 'buffer-ring' },
      slots.map((slot, index) => el('div', {
        class: `buffer-slot is-${slot.state || 'empty'}`,
        'data-morph-key': `slot-${index}`,
      },
        el('span', { class: 'buffer-slot-pos' }, String(index)),
        el('span', { class: 'buffer-slot-item' }, slot.item ? slot.item : '—'),
        (index === spec.head || index === spec.tail)
          ? el('span', { class: 'buffer-slot-flags' },
              index === spec.head ? el('span', { class: 'buffer-flag' }, 'head') : null,
              index === spec.tail ? el('span', { class: 'buffer-flag' }, 'tail') : null,
            )
          : null,
      )),
    ),
    spec.conditions && spec.conditions.length
      ? el('div', { class: 'buffer-conditions' },
          spec.conditions.map((cond, index) => el('div', {
            class: `cond-card is-${cond.state || 'free'}`,
            'data-morph-key': `cond-${index}`,
          },
            el('div', { class: 'cond-head' },
              el('span', { class: 'cond-name' }, cond.name),
              el('span', { class: 'cond-state' }, cond.state),
            ),
            el('p', { class: 'cond-detail' }, cond.detail),
            cond.waiters && cond.waiters.length
              ? el('div', { class: 'cond-waiters' }, cond.waiters.map((w) => el('span', { class: 'chip' }, w)))
              : null,
          )),
        )
      : null,
    spec.actors && spec.actors.length
      ? el('div', { class: 'buffer-actors' },
          spec.actors.map((actor, index) => el('div', {
            class: `buffer-actor is-${actor.state || 'idle'}`,
            'data-morph-key': `actor-${index}`,
          },
            el('span', { class: 'actor-thread' }, actor.thread),
            el('span', { class: 'actor-action' }, actor.action),
          )),
        )
      : null,
    caption(spec),
  );
}

function buildWaitgraph(spec) {
  const nodes = spec.nodes || [];
  const edges = spec.edges || [];
  const byId = new Map(nodes.map((node) => [node.id, node]));
  let chain = null;
  if (edges.length) {
    const seq = [edges[0].from];
    const labels = [];
    let cursor = edges[0].from;
    let ok = true;
    for (const edge of edges) {
      if (edge.from !== cursor) { ok = false; break; }
      labels.push(edge.label || '');
      seq.push(edge.to);
      cursor = edge.to;
    }
    if (ok) chain = { seq, labels };
  }
  const wrap = el('div', { class: 'wg-view' });
  if (chain) {
    const closes = chain.seq[0] === chain.seq[chain.seq.length - 1] && chain.seq.length > 2;
    const parts = [];
    chain.seq.forEach((id, index) => {
      const node = byId.get(id) || { label: id, type: 'thread', detail: '', state: 'normal' };
      parts.push(el('div', {
        class: `wg-node type-${node.type || 'thread'} is-${node.state || 'normal'}${closes && index === chain.seq.length - 1 ? ' is-return' : ''}`,
        'data-morph-key': `wg-node-${index}`,
      },
        el('span', { class: 'wg-kind' }, `${node.type || 'node'}${closes && index === chain.seq.length - 1 ? ' · back to start' : ''}`),
        el('strong', null, node.label),
        el('span', { class: 'wg-detail' }, node.detail || ''),
      ));
      if (index < chain.labels.length) {
        parts.push(el('div', { class: 'wg-edge', 'data-morph-key': `wg-edge-${index}` },
          el('span', { class: 'wg-edge-label' }, chain.labels[index]),
          el('span', { class: 'wg-edge-arrow', 'aria-hidden': 'true' }, '→'),
        ));
      }
    });
    wrap.appendChild(el('div', { class: `wg-chain${closes ? ' is-cycle' : ''}` }, parts));
  } else {
    wrap.appendChild(el('div', { class: 'wg-edge-list' },
      edges.map((edge) => el('div', { class: 'wg-edge-row' },
        el('span', { class: 'mono-chip' }, edge.from),
        el('span', null, `→ ${edge.to}`),
        edge.label ? el('span', { class: 'wg-detail' }, edge.label) : null,
      )),
    ));
  }
  if (spec.verdict) {
    wrap.appendChild(el('div', { class: `wg-verdict tone-${spec.verdict.tone || 'neutral'}` },
      el('span', { class: 'eyebrow' }, spec.verdict.title),
      el('p', null, spec.verdict.text),
    ));
  }
  wrap.appendChild(caption(spec));
  return wrap;
}

function buildFsblocks(spec) {
  return el('div', { class: 'fsblocks-view' },
    (spec.groups || []).map((group, groupIndex) => el('div', {
      class: 'fs-group',
      'data-morph-key': `fs-group-${groupIndex}`,
    },
      el('div', { class: 'fs-group-head' },
        el('span', { class: 'fs-group-label' }, group.label),
        group.note ? el('span', { class: 'fs-group-note' }, group.note) : null,
      ),
      el('div', { class: 'fs-blocks' },
        (group.blocks || []).map((block, blockIndex) => el('div', {
          class: `fs-block is-${block.state || 'used'}`,
          'data-morph-key': `fs-block-${groupIndex}-${blockIndex}`,
        },
          el('span', { class: 'fs-block-label' }, block.label),
          block.detail ? el('span', { class: 'fs-block-detail' }, block.detail) : null,
        )),
      ),
    )),
    caption(spec),
  );
}

const BUILDERS = {
  steps: buildSteps,
  kv: buildKv,
  layers: buildLayers,
  path: buildPath,
  annotation: buildAnnotation,
  cost: buildCost,
  states: buildStates,
  timeline: buildTimeline,
  addr: buildAddr,
  pagetable: buildPagetable,
  frames: buildFrames,
  memmap: buildMemmap,
  freelist: buildFreelist,
  interleave: buildInterleave,
  lock: buildLock,
  buffer: buildBuffer,
  waitgraph: buildWaitgraph,
  fsblocks: buildFsblocks,
};

function buildTree(spec) {
  const builder = BUILDERS[spec.kind];
  if (!builder) return null;
  const root = builder(spec);
  root.classList.add('view', `view-${spec.kind}`);
  root.setAttribute('data-view', spec.kind);
  return root;
}

// ── Keyed morph ─────────────────────────────────────────────────────────────

function keyOf(node) {
  return node && node.nodeType === 1 ? node.getAttribute('data-morph-key') : null;
}

function syncAttrs(from, to) {
  for (const attr of Array.from(from.attributes)) {
    if (!to.hasAttribute(attr.name)) from.removeAttribute(attr.name);
  }
  for (const attr of Array.from(to.attributes)) {
    if (from.getAttribute(attr.name) !== attr.value) from.setAttribute(attr.name, attr.value);
  }
}

function morph(oldNode, newNode) {
  if (!oldNode || !newNode) return newNode;
  if (oldNode.nodeType !== newNode.nodeType || oldNode.nodeName !== newNode.nodeName) {
    oldNode.replaceWith(newNode);
    return newNode;
  }
  if (oldNode.nodeType === 3) {
    if (oldNode.nodeValue !== newNode.nodeValue) oldNode.nodeValue = newNode.nodeValue;
    return oldNode;
  }
  if (oldNode.nodeType !== 1) return oldNode;
  syncAttrs(oldNode, newNode);

  const oldKids = Array.from(oldNode.childNodes);
  const newKids = Array.from(newNode.childNodes);
  const oldByKey = new Map();
  for (const kid of oldKids) {
    const key = keyOf(kid);
    if (key) oldByKey.set(key, kid);
  }
  const used = new Set();
  const placed = [];

  newKids.forEach((want, index) => {
    const key = keyOf(want);
    let match = null;
    if (key && oldByKey.has(key) && !used.has(oldByKey.get(key))) {
      match = oldByKey.get(key);
      match = morph(match, want);
    } else if (!key) {
      const candidate = oldKids[index];
      if (candidate && !used.has(candidate) && !keyOf(candidate)) {
        match = morph(candidate, want);
      }
    }
    if (!match) match = want;
    used.add(match);
    placed.push(match);
  });

  placed.forEach((node, index) => {
    const current = oldNode.childNodes[index] || null;
    if (current !== node) oldNode.insertBefore(node, current);
  });
  for (const kid of oldKids) {
    if (!used.has(kid) && kid.parentNode === oldNode) oldNode.removeChild(kid);
  }
  return oldNode;
}

/**
 * Render a view spec into `target`, diffing against the previous render when it
 * has the same kind. Unknown kinds render nothing and log an error.
 */
export function renderView(target, spec) {
  if (!spec || !spec.kind || !BUILDERS[spec.kind]) {
    console.error(`[views] unknown view kind: ${spec && spec.kind}`);
    target.replaceChildren();
    return null;
  }
  const next = buildTree(spec);
  const current = target.firstElementChild;
  if (current && current.getAttribute('data-view') === spec.kind) {
    morph(current, next);
    return current;
  }
  target.replaceChildren(next);
  return next;
}

/** Short accessible summary for a view spec (used as part of the stage label). */
export function viewAria(spec) {
  if (!spec || !spec.kind) return 'No visualization for this step.';
  const label = spec.kind === 'waitgraph' && spec.verdict ? `${spec.verdict.title}. ` : '';
  const cap = spec.caption ? `${spec.caption}` : '';
  const title = spec.title ? `${spec.title}. ` : '';
  return `${title}${label}${cap}`.trim() || `${spec.kind} diagram.`;
}
