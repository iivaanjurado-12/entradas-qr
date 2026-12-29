import { route } from '@/lib/api';
import { closeSession } from '@/lib/auth';

export const POST = route(null, async () => closeSession());
