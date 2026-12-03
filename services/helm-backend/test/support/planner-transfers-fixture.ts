import type { PlannerTransferMatrix } from '../../src/modules/planner/domain/transfers/phuket-area-transfer-matrix.v1';

/** Synthetic durations for disposable planner tests. */
export const PHUKET_TRANSFER_TEST_FIXTURE: PlannerTransferMatrix = {
    kata: { kata: 10, karon: 20, patong: 35, old_town: 45, bang_tao: 55, kamala: 40, panwa: 50 },
    karon: { kata: 20, karon: 10, patong: 25, old_town: 40, bang_tao: 50, kamala: 35, panwa: 45 },
    patong: { kata: 35, karon: 25, patong: 10, old_town: 35, bang_tao: 40, kamala: 25, panwa: 40 },
    old_town: { kata: 45, karon: 40, patong: 35, old_town: 10, bang_tao: 50, kamala: 45, panwa: 25 },
    bang_tao: { kata: 55, karon: 50, patong: 40, old_town: 50, bang_tao: 10, kamala: 20, panwa: 60 },
    kamala: { kata: 40, karon: 35, patong: 25, old_town: 45, bang_tao: 20, kamala: 10, panwa: 55 },
    panwa: { kata: 50, karon: 45, patong: 40, old_town: 25, bang_tao: 60, kamala: 55, panwa: 10 },
  };
