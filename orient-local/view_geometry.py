"""Orient Anything Small, with a relative turntable solver. No sample metadata."""
from itertools import combinations, permutations
from time import perf_counter

import numpy as np
from scipy import ndimage
from scipy.special import softmax
import torch

from small import model, prepare

RING = 'FRBL'
# Sum the model's 360 yaw bins over the four sectors. This is an uncalibrated score.
DIRECT_MIN = 0.60
PATCH = 14


def relative(labels):
    start = RING.index(labels[0])
    return ''.join(RING[(RING.index(ch) - start) % 4] for ch in labels)


@torch.inference_mode()
def encode(files, network=model):
    rgb = np.stack([prepare(f, True) for f in files])
    x = torch.from_numpy(rgb).float() / 255
    x = (x - torch.tensor([.485, .456, .406])) / torch.tensor([.229, .224, .225])
    device = next(network.parameters()).device
    tokens = network.dinov2(x.permute(0, 3, 1, 2).to(device)).last_hidden_state
    logits = network.down_sampler.net2(network.down_sampler.net1(tokens[:, 0]))[:, :360]
    return rgb, logits.cpu().numpy(), tokens[:, 1:].cpu().numpy()


def foreground(rgb):
    """Remove only border-connected neutral backdrop and white letterboxing."""
    a = rgb.astype(np.float32)
    edges = np.concatenate([a[:3].reshape(-1, 3), a[-3:].reshape(-1, 3),
                            a[:, :3].reshape(-1, 3), a[:, -3:].reshape(-1, 3)])
    dark = edges[edges.min(1) < 200]
    bg = np.median(dark if len(dark) > .15 * len(edges) else edges, axis=0)
    chroma = np.ptp(a, axis=-1)
    matte = ((a.min(-1) > 242) & (chroma < 12)) | (
        (np.max(abs(a - bg), axis=-1) < 38) & (chroma < 24))
    boundary = np.zeros_like(matte)
    boundary[[0, -1], :] = boundary[:, [0, -1]] = True
    return ~ndimage.binary_propagation(matte & boundary, mask=matte)


def pair_scores(rgb, patches, cues=None):
    """Estimate opposite-view shape agreement and signed motion of shared details."""
    n, count, _ = patches.shape
    w = round(count ** .5)
    y, x = np.mgrid[0:w, 0:w].reshape(2, -1) / (w - 1)
    masks = np.stack([foreground(im) for im in rgb])
    mass = masks.mean(axis=(1, 2)) * count
    # If fewer than eight patches survive in any image, disregard the matte.
    use_mask = bool(np.all((mass >= 8) & (mass <= count - 8)))
    if not use_mask:
        masks[:] = True
    weight = masks.reshape(n, w, PATCH, w, PATCH).mean((2, 4)).reshape(n, count)
    f = patches / (np.linalg.norm(patches, axis=-1, keepdims=True) + 1e-9)
    dy = y[None, :] - y[:, None]
    dx = np.clip(5 * (x[None, :] - x[:, None]), -1., 1.)
    opposite = np.zeros((n, n))
    motion = np.zeros((n, n))
    if cues is not None:
        cues['masks'] = masks
        cues['aligned'] = np.zeros((n, n))
        cues['turn'] = np.zeros((n, n))
        cx = x - (weight @ x / weight.sum(1))[:, None]
        cy = y - (weight @ y / weight.sum(1))[:, None]
    for i, j in combinations(range(n), 2):
        mirror = masks[j][:, ::-1]
        opposite[i, j] = opposite[j, i] = (masks[i] & mirror).sum() / (masks[i] | mirror).sum()
        pair = weight[i][:, None] * weight[j][None, :]
        similarity = f[i] @ f[j].T - .7 * dy**2
        similarity[pair < .2] = -2
        # Mutual soft matches reduce the influence of repeated texture.
        match = softmax(18 * similarity, axis=0) * softmax(18 * similarity, axis=1) * pair
        motion[i, j] = (dx * match).sum() / (match.sum() + 1e-7)
        motion[j, i] = -motion[i, j]
        if cues is not None:
            # Compare like-position patches. A mirror silhouette alone can
            # confuse left/right symmetry with the opposite camera position.
            overlap = pair.diagonal()
            aligned = np.sum(overlap * np.sum(f[i] * f[j], axis=1)) / (overlap.sum() + 1e-7)
            cues['aligned'][i,j] = cues['aligned'][j,i] = aligned
            if n == 2:
                # In an elevated view nearer details move one way, distant
                # details the other. Measure signed rotation about the object.
                cross = cy[i,:,None]*cx[j,None,:] - cx[i,:,None]*cy[j,None,:]
                turn = (cross * match).sum() / (match.sum() + 1e-7)
                cues['turn'][i,j], cues['turn'][j,i] = turn, -turn
                travel = ((cx[j, None, :] - cx[i, :, None]) * match).sum()
                cues['travel'] = float(travel / (match.sum() + 1e-7))
                delta = (1 - np.sum(f[i] * f[j], axis=1)).reshape(w, w)
                center = delta[w//4:3*w//4, w//4:3*w//4]
                cues['local_change'] = float(center.max() - delta.mean())
    return opposite, motion, use_mask


def rank_orbits(opposite, motion):
    # Image 1 anchors the frame. Fit cycles from pairwise observations alone.
    n = len(motion)
    ranks = []
    for slots in permutations((1, 2, 3), n - 1):
        pos = (0,) + slots
        shape, flow = [], []
        for i, j in combinations(range(n), 2):
            delta = (pos[j] - pos[i]) % 4
            if delta == 2:
                shape.append(opposite[i, j])
            else:
                flow.append(motion[i, j] if delta == 1 else -motion[i, j])
        score = np.mean(shape) + .5 * np.mean(flow)
        ranks.append((score, ''.join(RING[v] for v in pos)))
    ranks.sort(reverse=True)
    return ranks[0][1], float(ranks[0][0] - ranks[1][0])


def _chroma_distance(rgb):
    # A large change in the visible colour balance is evidence of occlusion.
    # Ignore neutral backgrounds and near-grey subjects.
    r, g, b = np.moveaxis(rgb.astype(np.float32) / 255, -1, 0)
    hue = (r - (g+b)/2) + 1j*np.sqrt(.75)*(g-b)
    mass = np.abs(hue).mean((1,2))
    if mass.min() < .05:
        return None
    mean = hue.mean((1,2)) / mass
    return np.abs(mean[:,None]-mean[None,:])


def _refine(rgb, shape, flow, cues, labels, relative_labels, gap):
    """Second opinion for ambiguous projections. Returns no change by default."""
    n = len(rgb)
    aligned = cues['aligned']
    if n == 2:
        turn = cues['turn'][0,1]
        # Require translation consistent with the rotation and reject
        # strong opposite silhouettes. Weak net flow alone is ambiguous.
        if (abs(turn) > .01 and abs(flow[0, 1]) < .12 and shape[0, 1] < .90
                and np.sign(turn) * cues['travel'] > .03):
            return ('FR' if turn > 0 else 'FL'), 'rotation'
        if (relative_labels == 'FF' and shape[0,1] > .90 and abs(flow[0,1]) < .06
                and cues['local_change'] > .30):
            return 'FB', 'detail'
    if n == 3 and shape.max() < .8:
        change = _chroma_distance(rgb)
        if change is not None and change.max() > .4:
            order, margin = rank_orbits(shape + .6 * change, flow)
            if margin > .01:
                return order, 'occlusion'
    if n == 4:
        # For confident sector duplicates, require a clear cycle with two
        # opposite pairs, and rule out matching same-view details.
        if len(set(relative_labels)) < n and labels == relative_labels:
            order, margin = rank_orbits(shape, flow)
            if margin >= .05 and shape.max(1).min() > .75 and aligned.max() < .8:
                return order, 'cycle'
        if gap is not None and gap < .05:
            # When one pair is poorly explained, allow a true repeated view.
            mirror = set(np.unravel_index(shape.argmax(),shape.shape))
            same = set(np.unravel_index(aligned.argmax(),aligned.shape))
            if (gap < .01 and shape.max() > .7 and aligned.max() > .75
                    and len(mirror & same) == 1 and shape.max(1).min() < .5):
                strong, = mirror & same
                weak, = same - mirror
                updated = list(labels)
                updated[weak] = labels[strong]
                return relative(updated), 'repeat'
            # A symmetric object can show nearly the same layout from its
            # two opposite corners. Require two mutually supporting pairs.
            pairings = sorted((aligned[0,k]+aligned[i,j])/2 for k,i,j in ((1,2,3),(2,1,3),(3,1,2)))
            if pairings[-1]-pairings[-2] > .1:
                order, margin = rank_orbits((shape + aligned)/2, flow)
                if margin > .01:
                    return order, 'layout'
    return labels, None


def solve(rgb, logits, features, refine=False, perspective=False, alignment_min=.65):
    sectors = np.roll(softmax(logits, axis=1), 45, axis=1).reshape(len(rgb), 4, 90).sum(-1)
    raw = ''.join('FLBR'[i] for i in sectors.argmax(1))
    support = sectors.max(1)
    labels = relative(raw)
    result = dict(raw=raw, angles=logits.argmax(1).tolist(),
                  support=np.round(support.astype(float), 3).tolist(), strategy='sector',
                  review=bool(len(rgb) > 1 and support.min() < DIRECT_MIN))
    # Never force duplicate images into different slots, or complete a partial upload.
    distinct = len({im.tobytes() for im in rgb}) == len(rgb)
    weak = support.min() < DIRECT_MIN
    check = refine and features is not None and len(set(labels)) < len(labels)
    if 2 <= len(rgb) <= 4 and distinct and (weak or check):
        cues = {} if refine else None
        shape, flow, masked = pair_scores(rgb, features, cues)
        if weak and len(rgb) == 2:
            # A pair has no cycle to verify. Keep the review flag set.
            shift = flow[0, 1]
            if masked and shape[0, 1] >= .72 and abs(shift) < .12:
                labels = 'FB'
            elif abs(shift) > 1e-6:
                labels = 'FR' if shift > 0 else 'FL'
            result.update(strategy='pair', silhouette=masked, shift=round(float(shift), 5))
        elif weak:
            orbit, margin = rank_orbits(shape, flow)
            if margin > 1e-6:
                labels = orbit
                result.update(strategy='orbit', silhouette=masked, gap=round(margin, 5),
                              review=bool(len(rgb) < 4 or margin < .05 or not masked))
        if refine and masked:
            candidate, reason = _refine(rgb, shape, flow, cues, labels, relative(raw), result.get('gap'))
            if candidate != labels:
                result.update(previous=labels, correction=reason, review=True)
                labels = candidate
            # A low-margin orbit assumes four unique slots. Check for a
            # partial turn only when earlier refinements left it unresolved.
            if (perspective and len(rgb) == 4 and result.get('gap', 1) < .05
                    and 'correction' not in result):
                from base_fit import fit_base
                fit = fit_base(cues['masks'], result['angles'], cues['aligned'], flow, alignment_min)
                if fit is not None:
                    bins, turns, error = fit
                    fitted = ''.join(RING[i] for i in bins)
                    if len(set(fitted)) < 4 and fitted != labels:
                        result.update(previous=labels, correction='perspective', review=True,
                                      relativeYaw=turns.tolist(), edgeError=round(error, 3))
                        labels = fitted
    return dict(result, labels=labels, reference='first')


def classify(files, network=model, variant="Small", refine=False, perspective=False):
    start = perf_counter()
    if not 1 <= len(files) <= 50:
        raise ValueError('需要 1 至 50 张图片')
    # Bounded memory. Patch matches are only needed for a single small orbit.
    rgb, logits, features = zip(*(encode(files[i:i+4], network) for i in range(0, len(files), 4)))
    trial = (refine or perspective) and variant == "Small"
    result = solve(np.concatenate(rgb), np.concatenate(logits), np.concatenate(features),
                   refine=trial, perspective=perspective and trial)
    if trial:
        result['geometryVersion'] = 'small-perspective-1' if perspective else 'small-review-1'
    return dict(result, model=f'Orient Anything {variant} + geometry',
                ms=round(1000 * (perf_counter() - start), 1), retry=False)
