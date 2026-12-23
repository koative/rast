import type { Shop } from '../../pages/legal'
import shop from '../../shop.json'

/** What is sold and where. All of it is public. Without a `buyUrl` nothing is sold, and nothing is limited. */
export const SHOP: Shop = shop

export const selling = () => SHOP.buyUrl !== ''
