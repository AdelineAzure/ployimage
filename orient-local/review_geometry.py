"""Local cross-check for V1 Large and for ordered, first-relative Gemma predictions."""
from itertools import combinations
from time import perf_counter

import numpy as np
from scipy import ndimage

import view_geometry as geo


def patch_features(rgb):
    """Match colour, contrast and gradients. No learned encoder or yaw head."""
    x = rgb.astype(np.float32) / 255
    n = len(x)

    def pool(values):
        return values.reshape(n, 32, 7, 32, 7, -1).mean((2, 4))

    y = pool(x)
    value = y.mean(3, keepdims=True)
    colour = y - value
    dy, dx = np.gradient(x.mean(3), axis=(1, 2))
    edge = pool(np.stack([abs(dx), abs(dy), dx, dy], axis=-1))
    smooth = ndimage.gaussian_filter(y, (0, 2, 2, 0))
    contrast = value - smooth.mean(3, keepdims=True)
    desc = np.concatenate([value - .5, 2 * colour, 4 * edge, 2 * contrast], axis=-1)
    desc = (desc - desc.mean((1, 2), keepdims=True)) / (desc.std((1, 2), keepdims=True) + .04)
    padded = np.pad(desc, ((0, 0), (1, 1), (1, 1), (0, 0)), mode='edge')
    blocks = np.lib.stride_tricks.sliding_window_view(padded, (4, 4), axis=(1, 2))
    return blocks[:, ::2, ::2].reshape(n, 256, -1)


def distinct(rgb):
    return len({im.tobytes() for im in rgb}) == len(rgb)


def gemma_check(rgb, labels, absolute=None):
    """Preserve repeats with visual support. Never infer a missing image."""
    n = len(rgb)
    if not 2 <= n <= 4 or not distinct(rgb):
        return labels, None
    cues = {}
    shape, flow, masked = geo.pair_scores(rgb, patch_features(rgb), cues)
    if n == 2:
        shift = flow[0, 1]
        if (masked and labels == 'FF' and shape[0, 1] > .9 and abs(shift) < .06
                and cues['local_change'] > .3):
            return 'FB', 'detail'
        if (masked and labels in ('FR', 'FL') and abs(shift) > .12
                and shape[0, 1] < .7 and np.sign(shift) * cues['travel'] > .025):
            return ('FR' if shift > 0 else 'FL'), 'motion'
        return labels, None

    aligned = cues['aligned']
    if n == 4 and masked and absolute and len(set(labels)) < n:
        # Gemma returns quadrant names, not degree estimates. Use only
        # well aligned patches and require three agreeing directions.
        from base_fit import fit_base
        angles = [90 * 'FLBR'.index(ch) for ch in absolute]
        fit = fit_base(cues['masks'], angles, aligned, flow, alignment_min=.70, max_shift=55)
        if fit is not None:
            order = ''.join(geo.RING[i] for i in fit[0])
            if sum(a == b for a, b in zip(labels, order)) >= 3:
                return order, 'base'

    for i, j in combinations(range(n), 2):
        if (labels[i] == labels[j] and aligned[i, j] > .65
                and aligned[i, j] >= aligned.max() - .02):
            return labels, None
    orbit, gap = geo.rank_orbits(shape, flow)
    if n == 3:
        # With only one opposite pair, require a clear solution.
        if masked and gap > .10:
            return orbit, 'orbit'
        return labels, None
    if masked and gap < .05:
        # Compare competing pairings on symmetric objects. Break a tie
        # only when the alternative follows both appearance and Gemma.
        pairs = sorted((aligned[0,k] + aligned[i,j])/2
                       for k,i,j in ((1,2,3), (2,1,3), (3,1,2)))
        if pairs[-1] - pairs[-2] > .1:
            alternative, _ = geo.rank_orbits((shape + aligned)/2, flow)
            if sum(a == b for a,b in zip(labels, alternative)) >= 3:
                return alternative, 'layout'

        candidate, reason = geo._refine(rgb, shape, flow, cues, orbit, labels, gap)
        if reason:
            return candidate, reason
    # Preserve a plausible duplicate when the silhouettes do not
    # support two pairs of opposite sides.
    if len(set(labels)) < 4 and shape.max(1).min() < .5 and gap < .05:
        return labels, None
    if len(set(labels)) == 4 and shape.max() < .75 and gap < .05:
        return labels, None
    if gap >= .01:
        return orbit, 'orbit'
    return labels, None


def gemma(files, labels, absolute):
    start = perf_counter()
    if (not isinstance(labels, str) or len(labels) != len(files)
            or not labels.startswith('F') or not set(labels) <= set(geo.RING)):
        raise ValueError('需要按首图换算的逐图方向')
    if (not isinstance(absolute, str) or len(absolute) != len(labels)
            or not set(absolute) <= set(geo.RING) or geo.relative(absolute) != labels):
        raise ValueError('原始方向与首图换算结果不一致')
    out, why = labels, None
    if 2 <= len(files) <= 4:
        rgb = np.stack([geo.prepare(f, True) for f in files])
        out, why = gemma_check(rgb, labels, absolute)
    return dict(labels=out, baselineLabels=labels, reference='first',
                review=out != labels, correction=why if out != labels else None,
                geometryVersion='gemma-local-1', localMs=round(1000*(perf_counter()-start), 1))


def large_check(rgb, logits, features):
    # Use Large's own embeddings. A higher top-sector score does not
    # guarantee that repeated sectors represent the same view.
    result = geo.solve(rgb, logits, features, refine=True, perspective=True,
                       alignment_min=.50)
    # Colour can change with lighting. Only use occlusion to overrule
    # an orbit if none of the three sectors was reliable.
    if result.get('correction') == 'occlusion' and max(result['support']) >= geo.DIRECT_MIN:
        result['labels'] = result.pop('previous')
        del result['correction']
    labels = result['labels']
    n = len(labels)
    if n not in (3, 4) or result.get('correction') or not distinct(rgb):
        return result
    raw = result['raw']
    low_margin = result.get('gap', 1) < .05
    if not low_margin and len(set(raw)) == n:
        return result

    def revise(order, reason):
        if order != labels:
            result.update(previous=labels, labels=order, correction=reason, review=True)
        return result

    if n == 4 and low_margin:
        yaw = np.array(result['angles'])
        steps = np.diff(np.sort(np.r_[yaw, yaw.min()+360]))
        # A full turn sampled at close to 90-degree intervals is stronger
        # evidence than a nearly tied match of symmetric silhouettes.
        if np.max(abs(steps - 90)) <= 20:
            order = ''.join(geo.RING[i] for i in ((yaw[0]-yaw+45) % 360)//90)
            if order != labels:
                return revise(order, 'spacing')
    cues = {}
    shape, flow, masked = geo.pair_scores(rgb, features, cues)
    if not masked:
        return result
    orbit, gap = geo.rank_orbits(shape, flow)
    if n == 3:
        if (len(set(raw)) < n and gap > .1 and shape.max() > .8
                and cues['aligned'].max() < .7):
            return revise(orbit, 'orbit')
        return result
    # Check collapsed sectors or an unreliable silhouette against pixel
    # features, without another network call.
    if len(set(raw)) == 1 or (low_margin and shape.max() < .5):
        _, motion, _ = geo.pair_scores(rgb, patch_features(rgb))
        alt, margin = geo.rank_orbits(shape, motion)
        if (len(set(raw)) == 1 and orbit == alt and margin > .01
                and cues['aligned'].max() < .75 and shape.max(1).min() > .7):
            return revise(alt, 'consensus')
        if low_margin and shape.max() < .5 and margin > .05:
            return revise(alt, 'motion')
    return result
