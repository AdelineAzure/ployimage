import itertools
import unittest
import numpy as np
from view_geometry import solve, rank_orbits, relative


class ViewTest(unittest.TestCase):
    def test_supported_count_and_repeat(self):
        for n in (1, 2, 3, 4, 5, 50):
            img = np.zeros((n, 224, 224, 3), 'uint8')
            logits = np.zeros((n, 360), 'f')
            r = solve(img, logits, None)
            self.assertEqual(r['labels'], 'F' * n)
            self.assertEqual(r['strategy'], 'sector')

    def test_confident_duplicate_directions_can_stay(self):
        rgb = np.arange(4, dtype='uint8')[:, None]
        logits = np.zeros((4, 360))
        logits[np.arange(4), [270, 270, 180, 270]] = 30
        result = solve(rgb, logits, None)
        self.assertEqual(result['raw'], 'RRBR')
        self.assertEqual(result['labels'], 'FFRF')

    def test_arbitrary_input_order(self):
        for seq in itertools.permutations('FRBL'):
            for n in (3, 4):
                p = np.array(['FRBL'.index(c) for c in seq[:n]])
                rotation = (p[None,:] - p[:,None]) % 4
                shape = (rotation == 2).astype(float)
                flow = np.sin(rotation * np.pi / 2)
                self.assertEqual(rank_orbits(shape, flow)[0], relative(seq[:n]))

    def test_opt_in_does_not_force_identical_images(self):
        for n in (1, 2, 3, 4, 5, 50):
            rgb = np.zeros((n, 224, 224, 3), 'uint8')
            logits = np.zeros((n, 360))
            self.assertEqual(solve(rgb, logits, None, refine=True), solve(rgb, logits, None))

    def test_rotation_requires_corroboration(self):
        from view_geometry import _refine
        shape = np.array([[0., .8], [.8, 0.]])
        flow = np.zeros((2, 2))
        cues = dict(aligned=flow, turn=np.array([[0., .02], [-.02, 0.]]), travel=.06)
        def check():
            return _refine([0, 1], shape, flow, cues, 'FB', 'FB', None)[0]
        self.assertEqual(check(), 'FR')
        cues['travel'] = -.06
        self.assertEqual(check(), 'FB')
        cues['turn'] *= -1
        self.assertEqual(check(), 'FL')
        shape[0, 1] = .98
        self.assertEqual(check(), 'FB')

    def test_localized_detail_flags_review_without_changing_default(self):
        from unittest.mock import patch
        def scores(rgb, patches, cues):
            if cues is not None:
                cues.update(aligned=None, turn=np.zeros((2, 2)), local_change=.5)
            return np.ones((2, 2)), np.zeros((2, 2)), True
        rgb = np.arange(2, dtype='uint8')[:, None]
        logits = np.zeros((2, 360))
        logits[:, 0] = 30
        with patch('view_geometry.pair_scores', side_effect=scores):
            self.assertEqual(solve(rgb, logits, [], False)['labels'], 'FF')
            trial = solve(rgb, logits, [], True)
            self.assertEqual((trial['previous'], trial['labels']), ('FF', 'FB'))
            self.assertTrue(trial['review'])


class PerspectiveTest(unittest.TestCase):
    @staticmethod
    def projections():
        # Orthographic limit of a rectangular plinth at several azimuths.
        yaw = np.array([27, 109, 139, 199])
        x = np.arange(224) - 112
        masks = []
        for angle in yaw:
            theta = np.radians(angle)
            u, v = np.cos(theta), np.sin(theta)
            px, pz = np.array([[u, v], [-v, u]]) @ np.array(
                [[-1, -1, 1, 1], [-1, 1, -1, 1]])
            floor = np.full(224, -1.)
            for i,j in ((0,1),(1,3),(3,2),(2,0)):
                ends = 36 * px[[i,j]]
                inside = (x >= ends.min()) & (x <= ends.max())
                t = (x[inside]-ends[0])/(ends[1]-ends[0])
                line = 168 + 10*(pz[i] + t*(pz[j]-pz[i]))
                floor[inside] = np.maximum(floor[inside], line)
            masks.append(np.arange(224)[:, None] <= floor)
        flow = np.sin(np.radians(yaw[None,:]-yaw[:,None]))
        return np.array(masks), (-yaw)%360, np.ones_like(flow), flow

    def test_perspective_order(self):
        from base_fit import fit_base
        masks, angles, aligned, flow = self.projections()
        for ids in ([0,1,2,3],[1,3,2,0],[3,0,2,1]):
            sel = np.ix_(ids,ids)
            bins, _, _ = fit_base(masks[ids], angles[ids], aligned[sel], flow[sel])
            self.assertEqual(''.join('FRBL'[i] for i in bins), relative(['FRRB'[i] for i in ids]))

    def test_missing_or_conflicting_evidence(self):
        from base_fit import fit_base
        masks, angles, aligned, flow = self.projections()
        for conflict in (flow*0, -flow):
            self.assertIsNone(fit_base(masks, angles, aligned, conflict))
        self.assertIsNone(fit_base(np.zeros_like(masks), angles, aligned, flow))
        masks[0,:,110:114] = False
        self.assertIsNone(fit_base(masks, angles, aligned, flow))


class ReviewTest(unittest.TestCase):
    def test_gemma_original_reference(self):
        from review_geometry import gemma
        for a,b in [('F','FR'),('FB','FF'),('LR','LR'),('FX','FL'),(None,'FF')]:
            with self.assertRaises(ValueError):
                gemma([None,None],a,b)
        self.assertEqual(gemma([None]*5, 'FFRBL', 'FFRBL')['labels'], 'FFRBL')

    def test_no_forced_four_views(self):
        from review_geometry import large_check, gemma_check
        for n in range(1,5):
            img = np.zeros((n,224,224,3), 'uint8')
            logits = np.zeros((n,360), 'f')
            self.assertEqual(large_check(img,logits,None)['labels'],'F'*n)
            self.assertEqual(gemma_check(img,'F'*n),('F'*n,None))

    def test_even_spacing_does_not_override_clear_prediction(self):
        from review_geometry import large_check
        img = np.zeros((4,224,224,3),'uint8')
        img[:,0,0,0] = np.arange(4)
        logits = np.zeros((4,360), 'f')
        logits[np.arange(4),[0,270,180,90]] = 25
        self.assertEqual(large_check(img,logits,None)['labels'], 'FRBL')


if __name__ == '__main__':
    unittest.main()
