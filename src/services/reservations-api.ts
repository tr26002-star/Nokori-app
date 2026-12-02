import { getSupabaseClient, hasSupabaseConfig } from './supabase';
import { getCurrentApprovedBusiness } from './account-api';
import type {
  ClientReservationRow,
  ReservationBookingRow,
  ReservationRow,
  SellerReservationLookupRow,
} from './supabase.types';

export type ReservationStatus = 'pending' | 'delivered' | 'cancelled' | 'not_collected';

export type Reservation = {
  id: string;
  ticketCode: string;
  customerName: string;
  customerPhone: string;
  productId: string;
  productName: string;
  packs: number;
  totalPrice: number;
  commissionAmount: number;
  totalPaid: number;
  paymentStatus: 'pagada_simulada' | 'historica' | 'pagada' | 'pendiente' | 'fallida' | 'reembolsada';
  paymentProvider: 'wompi_simulado' | 'historico' | 'wompi';
  pickupStart: string;
  pickupEnd: string;
  pickupTime: string;
  status: ReservationStatus;
  createdAt: string;
};

export type ClientReservation = {
  id: string;
  ticketCode: string;
  sellerId: string;
  sellerName: string;
  sellerAddress: string | null;
  sellerLatitude: number | null;
  sellerLongitude: number | null;
  productId: string;
  productName: string;
  category: string;
  description: string;
  imageUrl: string | null;
  customerName: string;
  packs: number;
  totalPrice: number;
  pickupStart: string;
  pickupEnd: string;
  pickupTime: string;
  status: ReservationStatus;
  createdAt: string;
};

export type ReservationConfirmation = Reservation & {
  remainingQuantity: number;
};

type ReservationDataRow = Omit<ReservationRow, 'customer_id'>;

function requireSupabase() {
  if (!hasSupabaseConfig()) {
    throw new Error('Configura Supabase para guardar y sincronizar las reservas.');
  }
  return getSupabaseClient();
}

function toReservation(row: ReservationDataRow): Reservation {
  const totalPaid = Number(row.total_paid);
  const commissionAmount = Number(row.commission_amount);
  if (!Number.isFinite(totalPaid) || !Number.isFinite(commissionAmount)) {
    throw new Error('La base de datos devolvió un total de reserva no válido.');
  }
  return {
    id: row.id,
    ticketCode: row.ticket_code,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    productId: row.product_id,
    productName: row.product_name,
    packs: row.packs,
    totalPrice: totalPaid,
    commissionAmount,
    totalPaid,
    paymentStatus: row.payment_status,
    paymentProvider: row.payment_provider,
    pickupStart: row.pickup_start,
    pickupEnd: row.pickup_end,
    pickupTime: `${row.pickup_start} – ${row.pickup_end}`,
    status: row.status,
    createdAt: row.created_at,
  };
}

function toClientReservation(row: ClientReservationRow): ClientReservation {
  const totalPrice = Number(row.total_price);
  return {
    id: row.id,
    ticketCode: row.ticket_code,
    sellerId: row.seller_id,
    sellerName: row.seller_name || 'Comercio local',
    sellerAddress: row.seller_address,
    sellerLatitude: row.seller_latitude,
    sellerLongitude: row.seller_longitude,
    productId: row.product_id,
    productName: row.product_name,
    category: row.product_category || 'Comida',
    description: row.product_description || '',
    imageUrl: row.product_image_url || null,
    customerName: row.customer_name,
    packs: row.packs,
    totalPrice: Number.isFinite(totalPrice) ? totalPrice : 0,
    pickupStart: row.pickup_start,
    pickupEnd: row.pickup_end,
    pickupTime: `${row.pickup_start} – ${row.pickup_end}`,
    status: row.status,
    createdAt: row.created_at,
  };
}

export async function reserveProduct(
  productId: string,
  customerName: string,
  packs: number,
  customerPhone: string,
): Promise<ReservationConfirmation> {
  const { data, error } = await requireSupabase().rpc('reserve_product', {
    p_product_id: productId,
    p_customer_name: customerName.trim(),
    p_packs: packs,
    p_customer_phone: customerPhone,
  });
  if (error) throw new Error(error.message);
  const booking: ReservationBookingRow | undefined = data?.[0];
  if (!booking) throw new Error('No recibimos la confirmación de la reserva. Actualiza la oferta e inténtalo otra vez.');

  const { remaining_quantity: remainingQuantity, ...row } = booking;
  return { ...toReservation(row), remainingQuantity };
}

export async function getClientReservations(): Promise<ClientReservation[]> {
  const supabase = requireSupabase();
  const { data: initialSession, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const userId = initialSession.session?.user.id;
  if (!userId) throw new Error('Inicia sesión con tu cuenta de cliente para ver tus reservas.');

  const { data, error } = await supabase.rpc('get_client_reservations');
  if (error) throw new Error(error.message);

  const { data: currentSession, error: currentSessionError } = await supabase.auth.getSession();
  if (currentSessionError) throw currentSessionError;
  if (currentSession.session?.user.id !== userId) {
    throw new Error('La sesión cambió. Vuelve a cargar tus reservas.');
  }

  return (data || []).map(toClientReservation);
}

export async function getSellerReservations(): Promise<Reservation[]> {
  const supabase = requireSupabase();
  if (!await getCurrentApprovedBusiness()) {
    throw new Error('Solo un negocio aprobado puede consultar sus reservas.');
  }
  const { data: initialSession, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const userId = initialSession.session?.user.id;
  if (!userId) throw new Error('Inicia sesión con tu cuenta de vendedor para ver tus reservas.');

  const { data, error } = await supabase.rpc('get_seller_reservations');
  if (error) throw error;
  const { data: currentSession, error: currentSessionError } = await supabase.auth.getSession();
  if (currentSessionError) throw currentSessionError;
  if (currentSession.session?.user.id !== userId) {
    throw new Error('La sesión cambió. Vuelve a cargar las reservas del negocio.');
  }
  return (data || []).map(toReservation);
}

export async function getSellerReservationPurchaseCodes(): Promise<Record<string, string>> {
  const supabase = requireSupabase();
  if (!await getCurrentApprovedBusiness()) {
    throw new Error('Solo un negocio aprobado puede consultar los códigos de sus reservas.');
  }
  const { data: initialSession, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const userId = initialSession.session?.user.id;
  if (!userId) throw new Error('Inicia sesión con tu cuenta de vendedor para consultar estos códigos.');

  const { data, error } = await supabase.rpc('get_seller_reservation_purchase_codes');
  if (error) throw error;

  const { data: currentSession, error: currentSessionError } = await supabase.auth.getSession();
  if (currentSessionError) throw currentSessionError;
  if (currentSession.session?.user.id !== userId) {
    throw new Error('La sesión cambió. Vuelve a cargar los códigos de las reservas.');
  }

  return (data || []).reduce<Record<string, string>>(
    (codes, row) => {
      if (row.purchase_code) codes[row.reservation_id] = row.purchase_code;
      return codes;
    },
    {},
  );
}

export async function searchSellerReservationsByCode(code: string): Promise<SellerReservationLookupRow[]> {
  const supabase = requireSupabase();
  if (!await getCurrentApprovedBusiness()) {
    throw new Error('Solo un negocio aprobado puede buscar sus reservas.');
  }
  const { data: initialSession, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const userId = initialSession.session?.user.id;
  if (!userId) throw new Error('Inicia sesión con tu cuenta de vendedor para buscar reservas.');

  const normalizedCode = code.trim().replace(/^#/, '').toUpperCase();
  const { data, error } = await supabase.rpc('search_seller_reservations_by_code', {
    p_code: normalizedCode,
  });
  if (error) throw error;

  const { data: currentSession, error: currentSessionError } = await supabase.auth.getSession();
  if (currentSessionError) throw currentSessionError;
  if (currentSession.session?.user.id !== userId) {
    throw new Error('La sesión cambió. Vuelve a buscar la reserva.');
  }

  return data || [];
}

export async function markReservationAsDelivered(id: string): Promise<Reservation[]> {
  if (!await getCurrentApprovedBusiness()) {
    throw new Error('Solo un negocio aprobado puede confirmar la recogida de una reserva.');
  }
  const { data, error } = await requireSupabase().rpc('mark_reservation_delivered', {
    p_reservation_id: id,
  });
  if (error) throw new Error(error.message);
  if (data !== true) throw new Error('El servidor no confirmó la recogida del pack.');
  return getSellerReservations();
}

export async function markReservationAsNotCollected(id: string): Promise<Reservation[]> {
  if (!await getCurrentApprovedBusiness()) {
    throw new Error('Solo un negocio aprobado puede actualizar sus reservas.');
  }
  const { data, error } = await requireSupabase().rpc('mark_reservation_not_collected', {
    p_reservation_id: id,
  });
  if (error) throw new Error(error.message);
  if (data !== true) {
    throw new Error('El servidor no confirmó la devolución de los packs al inventario.');
  }
  return getSellerReservations();
}

export async function cancelReservation(reservationId: string, ticketCode: string): Promise<void> {
  const cleanCode = ticketCode.trim().replace(/^#/, '');
  const { data, error } = await requireSupabase().rpc('cancel_reservation', {
    p_reservation_id: reservationId,
    p_ticket_code: cleanCode,
  });
  if (error) throw new Error(error.message);
  if (data !== true) {
    throw new Error('El servidor no confirmó la cancelación de la reserva.');
  }
}
