import { semanticId, type SemanticId } from '@workspace/business-primitives';

const context = 'balance-management';

export const BalanceManagementEvents = {
  topUpCredited: semanticId(context, 'domain-event', 'top-up-credited'),
  rewardCredited: semanticId(context, 'domain-event', 'reward-credited'),
  refundCredited: semanticId(context, 'domain-event', 'refund-credited'),
  conversionCredited: semanticId(
    context,
    'domain-event',
    'conversion-credited',
  ),
  consumptionDebited: semanticId(
    context,
    'domain-event',
    'consumption-debited',
  ),
  usageDepleted: semanticId(context, 'domain-event', 'usage-depleted'),
  debtChargedOff: semanticId(context, 'domain-event', 'debt-charged-off'),
  lotRecorded: semanticId(context, 'domain-event', 'lot-recorded'),
  lotHeld: semanticId(context, 'domain-event', 'lot-held'),
  lotHoldReleased: semanticId(context, 'domain-event', 'lot-hold-released'),
  lotAdjusted: semanticId(context, 'domain-event', 'lot-adjusted'),
  earningConverted: semanticId(context, 'domain-event', 'earning-converted'),
  lotPaidOut: semanticId(context, 'domain-event', 'lot-paid-out'),
} as const satisfies Record<string, SemanticId>;
