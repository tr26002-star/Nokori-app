import {
  getSellerReservationPurchaseCodes,
  getSellerReservations,
  markReservationAsDelivered,
  markReservationAsNotCollected,
  searchSellerReservationsByCode,
  type Reservation,
  type ReservationStatus,
} from '@/services/reservations-api';
import { formatPhoneForDisplay } from '@/services/phone';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Eyebrow, Screen, palette } from '../shared/screen-ui';

type FilterTab = 'all' | 'pending' | 'history';

function getReservationStatusLabel(status: ReservationStatus): string {
  switch (status) {
    case 'pending':
      return 'Pendiente';
    case 'delivered':
      return 'Recogida';
    case 'cancelled':
      return 'Cancelada';
    case 'not_collected':
      return 'No recogida';
  }
}

export default function SellerReservationsScreen() {
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [purchaseCodes, setPurchaseCodes] = useState<Record<string, string>>({});
  const [purchaseCodesLoading, setPurchaseCodesLoading] = useState(true);
  const [purchaseCodesError, setPurchaseCodesError] = useState('');
  const purchaseCodesRequestId = useRef(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [searchCode, setSearchCode] = useState('');
  const [reservationCode, setReservationCode] = useState('');
  const [codeLookupResults, setCodeLookupResults] = useState<Awaited<ReturnType<typeof searchSellerReservationsByCode>> | null>(null);
  const [codeLookupLoading, setCodeLookupLoading] = useState(false);
  const [codeLookupError, setCodeLookupError] = useState('');

  // Cargar reservas limpias cada vez que el vendedor entra a la pantalla
  const loadReservations = useCallback(async () => {
    try {
      const data = await getSellerReservations();
      setReservations(data);
      setLoadError('');
    } catch (err) {
      console.error('Error al cargar reservas:', err);
      setLoadError(err instanceof Error ? err.message : 'No se pudieron cargar las reservas.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadPurchaseCodes = useCallback(async () => {
    const requestId = purchaseCodesRequestId.current + 1;
    purchaseCodesRequestId.current = requestId;
    setPurchaseCodesLoading(true);
    setPurchaseCodes({});
    setPurchaseCodesError('');
    try {
      const data = await getSellerReservationPurchaseCodes();
      if (requestId === purchaseCodesRequestId.current) setPurchaseCodes(data);
    } catch (err) {
      console.error('Error al cargar los códigos de compra de las reservas:', err);
      if (requestId === purchaseCodesRequestId.current) {
        setPurchaseCodesError(err instanceof Error
          ? err.message
          : 'No se pudieron cargar los códigos de compra.');
      }
    } finally {
      if (requestId === purchaseCodesRequestId.current) setPurchaseCodesLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadReservations();
      void loadPurchaseCodes();
      const refreshInterval = setInterval(() => {
        void loadReservations();
        void loadPurchaseCodes();
      }, 20000);
      return () => {
        clearInterval(refreshInterval);
        purchaseCodesRequestId.current += 1;
      };
    }, [loadPurchaseCodes, loadReservations])
  );

  // Filtrado reactivo por pestaña y por código/nombre
  const filteredReservations = useMemo(() => {
    return reservations.filter((item) => {
      const matchesTab = filterTab === 'all'
        ? true
        : filterTab === 'pending'
          ? item.status === 'pending'
          : item.status !== 'pending';
      const matchesSearch = searchCode.trim()
        ? item.ticketCode.toLowerCase().includes(searchCode.trim().toLowerCase()) ||
          item.customerName.toLowerCase().includes(searchCode.trim().toLowerCase()) ||
          (purchaseCodes[item.id] || '').toLowerCase().includes(searchCode.trim().toLowerCase())
        : true;
      return matchesTab && matchesSearch;
    });
  }, [reservations, filterTab, searchCode, purchaseCodes]);

  async function handleMarkAsDelivered(reservation: Reservation) {
    Alert.alert(
      'Confirmar recogida del pack',
      `¿Confirmas que ${reservation.customerName} recogió ${reservation.packs} ${reservation.packs === 1 ? 'pack' : 'packs'} con el código #${reservation.ticketCode}? Importe registrado (simulación): $${reservation.totalPrice.toFixed(2)}.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Confirmar recogida',
          onPress: async () => {
            try {
              const updated = await markReservationAsDelivered(reservation.id);
              setReservations(updated);
              Alert.alert(
                '¡Pack recogido!',
                `La reserva #${reservation.ticketCode} fue marcada como recogida.`
              );
            } catch (cause) {
              Alert.alert(
                'Error',
                cause instanceof Error ? cause.message : 'No se pudo actualizar el estado de la reserva.',
              );
            }
          },
        },
      ]
    );
  }

  function handleMarkAsNotCollected(reservation: Reservation) {
    Alert.alert(
      'Cliente no recogió el pack',
      `¿Confirmas que el cliente no llegó por ${reservation.packs} ${reservation.packs === 1 ? 'pack' : 'packs'} de ${reservation.productName}? Las unidades volverán al inventario y la reserva pasará al Historial del cliente como “No recogida”.`,
      [
        { text: 'Volver', style: 'cancel' },
        {
          text: 'Devolver al inventario',
          style: 'destructive',
          onPress: async () => {
            try {
              const updated = await markReservationAsNotCollected(reservation.id);
              setReservations(updated);
              Alert.alert(
                'Inventario actualizado',
                `${reservation.packs} ${reservation.packs === 1 ? 'pack fue devuelto' : 'packs fueron devueltos'} al inventario. La reserva #${reservation.ticketCode} quedó como no recogida.`
              );
            } catch (cause) {
              Alert.alert(
                'No se pudo actualizar',
                cause instanceof Error ? cause.message : 'No se pudo devolver el pack al inventario.',
              );
            }
          },
        },
      ]
    );
  }

  const pendingCount = reservations.filter((r) => r.status === 'pending').length;
  const historyCount = reservations.length - pendingCount;

  async function handleSearchByCode() {
    if (codeLookupLoading) return;
    if (!reservationCode.trim()) {
      setCodeLookupResults(null);
      setCodeLookupError('Escribe o pega el código del cliente.');
      return;
    }

    setCodeLookupLoading(true);
    setCodeLookupResults(null);
    setCodeLookupError('');
    try {
      setCodeLookupResults(await searchSellerReservationsByCode(reservationCode));
    } catch (cause) {
      setCodeLookupError(cause instanceof Error
        ? cause.message
        : 'No se pudo buscar la reserva.');
    } finally {
      setCodeLookupLoading(false);
    }
  }

  return (
    <Screen contentStyle={styles.screenContent} showBottomNav showBrand={false} showDecorations={false}>
      {/* Cabecera idéntica al diseño del PDF */}
      <View style={styles.header}>
        <Eyebrow>RECOGIDAS</Eyebrow>
        <Text style={styles.title}>Reservas del negocio</Text>
        <Text style={styles.subtitle}>Busca la reserva con el código del cliente o valida el ticket al entregar cada pedido.</Text>
      </View>

      <View style={styles.codeLookupCard}>
        <Text style={styles.codeLookupTitle}>Buscar reserva por código</Text>
        <Text style={styles.codeLookupHint}>
          Escribe o pega el código de compra o de reserva que mostró el cliente.
        </Text>
        <TextInput
          accessibilityLabel="Código de compra o de reserva"
          autoCapitalize="characters"
          autoCorrect={false}
          editable={!codeLookupLoading}
          maxLength={9}
          onChangeText={(value) => {
            setReservationCode(value);
            setCodeLookupResults(null);
            setCodeLookupError('');
          }}
          onSubmitEditing={() => { void handleSearchByCode(); }}
          placeholder="Ej. ABCD-EFGH o 1A2B3C4D"
          placeholderTextColor="#A39BA7"
          returnKeyType="search"
          style={styles.codeLookupInput}
          value={reservationCode}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: codeLookupLoading }}
          disabled={codeLookupLoading}
          onPress={() => { void handleSearchByCode(); }}
          style={[styles.codeLookupButton, codeLookupLoading && styles.codeLookupButtonDisabled]}
        >
          {codeLookupLoading ? <ActivityIndicator color={palette.white} size="small" /> : null}
          <Text style={styles.codeLookupButtonText}>
            {codeLookupLoading ? 'Buscando…' : 'Buscar reserva'}
          </Text>
        </Pressable>
        {codeLookupError ? (
          <Text accessibilityRole="alert" style={styles.codeLookupError}>
            {codeLookupError}
          </Text>
        ) : null}
        {codeLookupResults !== null ? (
          codeLookupResults.length === 0 ? (
            <Text accessibilityRole="alert" style={styles.codeLookupNoResults}>
              No se encontró ninguna reserva con ese código.
            </Text>
          ) : (
            <View style={styles.codeLookupMatches}>
              <Text style={styles.codeLookupMatchCount}>
                Reservas encontradas: {codeLookupResults.length}
              </Text>
              {codeLookupResults.map((item) => (
                <View key={item.id} style={styles.codeLookupResult}>
                  <View style={styles.codeLookupResultHeader}>
                    <Text style={styles.codeLookupTicket}>Reserva #{item.ticket_code}</Text>
                    <Text style={[
                      styles.codeLookupStatus,
                      item.status === 'pending' ? styles.pendingStatus
                        : item.status === 'delivered' ? styles.deliveredStatus
                          : item.status === 'not_collected' ? styles.notCollectedStatus
                            : styles.cancelledStatus,
                    ]}>
                      {getReservationStatusLabel(item.status)}
                    </Text>
                  </View>
                  <Text style={styles.codeLookupCustomer}>{item.customer_name}</Text>
                  <Text style={styles.codeLookupDetail}>
                    {item.product_name} · {item.packs} {item.packs === 1 ? 'pack' : 'packs'}
                  </Text>
                  <Text style={styles.codeLookupDetail}>
                    Recogida: {item.pickup_start} – {item.pickup_end}
                  </Text>
                </View>
              ))}
            </View>
          )
        ) : null}
      </View>

      {/* Buscador y pestañas solo se muestran si existen pedidos */}
      {reservations.length > 0 ? (
        <>
          <View style={styles.searchWrapper}>
            <SymbolView
              name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }}
              tintColor={palette.muted}
              size={18}
              style={styles.searchIcon}
            />
            <TextInput
              placeholder="Buscar por ticket, código de compra o cliente..."
              placeholderTextColor="#A39BA7"
              value={searchCode}
              onChangeText={setSearchCode}
              style={styles.searchInput}
              autoCapitalize="characters"
            />
            {searchCode ? (
              <Pressable onPress={() => setSearchCode('')} style={styles.clearSearch}>
                <SymbolView name={{ ios: 'xmark.circle.fill', android: 'cancel', web: 'cancel' }} tintColor={palette.muted} size={16} />
              </Pressable>
            ) : null}
          </View>

          <View style={styles.tabBar}>
            <Pressable
              onPress={() => setFilterTab('all')}
              style={[styles.tabButton, filterTab === 'all' && styles.tabButtonActive]}
            >
              <Text style={[styles.tabText, filterTab === 'all' && styles.tabTextActive]}>
                Todas ({reservations.length})
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setFilterTab('pending')}
              style={[styles.tabButton, filterTab === 'pending' && styles.tabButtonActive]}
            >
              <Text style={[styles.tabText, filterTab === 'pending' && styles.tabTextActive]}>
                Pendientes ({pendingCount})
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setFilterTab('history')}
              style={[styles.tabButton, filterTab === 'history' && styles.tabButtonActive]}
            >
              <Text style={[styles.tabText, filterTab === 'history' && styles.tabTextActive]}>
                Finalizadas ({historyCount})
              </Text>
            </Pressable>
          </View>
        </>
      ) : null}

      {purchaseCodesError && reservations.length > 0 ? (
        <View accessibilityRole="alert" style={styles.purchaseCodeErrorCard}>
          <Text style={styles.purchaseCodeErrorText}>
            No se pudieron cargar los códigos de compra: {purchaseCodesError}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => { void loadPurchaseCodes(); }}
            style={styles.purchaseCodeRetryButton}
          >
            <Text style={styles.purchaseCodeRetryText}>Reintentar códigos</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Estado de carga */}
      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator color={palette.purple} size="large" />
          <Text style={styles.loadingText}>Cargando reservas...</Text>
        </View>
      ) : loadError ? (
        <View accessibilityRole="alert" style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No pudimos cargar las reservas</Text>
          <Text style={styles.emptyDescription}>{loadError}</Text>
          <Pressable accessibilityRole="button" onPress={() => { void loadReservations(); }} style={styles.retryButton}>
            <Text style={styles.retryButtonText}>Intentar de nuevo</Text>
          </Pressable>
        </View>
      ) : reservations.length === 0 || filteredReservations.length === 0 ? (
        /* Estado Vacío idéntico al PDF */
        <View style={styles.emptyCard}>
          <View style={styles.receiptIcon}>
            <SymbolView
              name={{ ios: 'doc.text.fill', android: 'receipt_long', web: 'receipt_long' }}
              tintColor={palette.purple}
              size={28}
            />
          </View>
          <Text style={styles.emptyTitle}>Todavía no tienes pedidos</Text>
          <Text style={styles.emptyDescription}>
            Las reservas aparecerán aquí cuando un cliente compre uno de tus productos.
          </Text>
        </View>
      ) : (
        /* Lista de Reservas */
        <View style={styles.reservationsList}>
          {filteredReservations.map((item) => (
            <View key={item.id} style={styles.reservationCard}>
              <View style={styles.cardHeader}>
                <View style={styles.customerInfo}>
                  <Text style={styles.customerName}>{item.customerName}</Text>
                  {item.customerPhone ? (
                    <Text style={styles.customerPhone}>Tel: {formatPhoneForDisplay(item.customerPhone)}</Text>
                  ) : null}
                  <Text style={styles.purchaseCodeLabel}>CÓDIGO DE COMPRA</Text>
                  <Text style={styles.purchaseCodeValue}>
                    {purchaseCodes[item.id] || (purchaseCodesLoading
                      ? 'Cargando...'
                      : purchaseCodesError
                        ? 'No disponible'
                        : 'Sin código asociado')}
                  </Text>
                </View>

                <View style={styles.ticketBadge}>
                  <Text style={styles.ticketBadgeLabel}>TICKET</Text>
                  <Text style={styles.ticketCode}>#{item.ticketCode}</Text>
                </View>
              </View>

              <View style={styles.productDetailRow}>
                <View style={styles.packsIndicator}>
                  <Text style={styles.packsText}>{item.packs}x</Text>
                </View>
                <Text style={styles.productName} numberOfLines={2}>
                  {item.productName}
                </Text>
                <Text style={styles.packsDescription}>
                  {item.packs} {item.packs === 1 ? 'pack reservado' : 'packs reservados'}
                </Text>
              </View>

              <View style={styles.divider} />

              <View style={styles.cardFooter}>
                <View>
                  <Text style={styles.footerLabel}>Horario de recogida</Text>
                  <Text style={styles.footerValue}>{item.pickupTime}</Text>
                </View>
                <View style={styles.priceContainer}>
                  <Text style={styles.footerLabel}>Cobrar en tienda</Text>
                  <Text style={styles.totalPrice}>${item.totalPrice.toFixed(2)}</Text>
                </View>
              </View>

              {item.status === 'pending' ? (
                <View style={styles.reservationActions}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => { void handleMarkAsDelivered(item); }}
                    style={styles.deliverButton}
                  >
                    <SymbolView
                      name={{ ios: 'checkmark.circle.fill', android: 'check_circle', web: 'check_circle' }}
                      tintColor={palette.white}
                      size={18}
                    />
                    <Text style={styles.deliverButtonText}>Marcar como recogida</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => handleMarkAsNotCollected(item)}
                    style={styles.noShowButton}
                  >
                    <SymbolView
                      name={{ ios: 'arrow.uturn.backward.circle.fill', android: 'undo', web: 'undo' }}
                      tintColor="#9B5200"
                      size={17}
                    />
                    <Text style={styles.noShowButtonText}>No recogida · devolver al inventario</Text>
                  </Pressable>
                </View>
              ) : item.status === 'delivered' ? (
                <View style={styles.deliveredBadge}>
                  <SymbolView
                    name={{ ios: 'checkmark', android: 'done', web: 'done' }}
                    tintColor="#2E7D32"
                    size={16}
                  />
                  <Text style={styles.deliveredBadgeText}>Recogida por el cliente</Text>
                </View>
              ) : item.status === 'not_collected' ? (
                <View style={styles.noShowBadge}>
                  <SymbolView
                    name={{ ios: 'arrow.uturn.backward.circle.fill', android: 'undo', web: 'undo' }}
                    tintColor="#9B5200"
                    size={16}
                  />
                  <Text style={styles.noShowBadgeText}>No recogida · inventario devuelto</Text>
                </View>
              ) : (
                <View style={styles.cancelledBadge}>
                  <SymbolView
                    name={{ ios: 'xmark.circle.fill', android: 'cancel', web: 'cancel' }}
                    tintColor="#C2414C"
                    size={16}
                  />
                  <Text style={styles.cancelledBadgeText}>Cancelada por el cliente</Text>
                </View>
              )}
            </View>
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  screenContent: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 20, paddingBottom: 28 },
  header: { marginBottom: 18 },
  title: { color: palette.purpleDark, fontSize: 30, fontWeight: '800', lineHeight: 36 },
  subtitle: { color: palette.muted, fontSize: 13, lineHeight: 19, marginTop: 4 },
  codeLookupCard: {
    backgroundColor: palette.white,
    borderColor: palette.border,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 16,
    padding: 15,
  },
  codeLookupTitle: { color: palette.purpleDark, fontSize: 16, fontWeight: '800' },
  codeLookupHint: { color: palette.muted, fontSize: 12, lineHeight: 17, marginTop: 4 },
  codeLookupInput: {
    backgroundColor: palette.white,
    borderColor: palette.border,
    borderRadius: 10,
    borderWidth: 1,
    color: palette.text,
    fontSize: 15,
    letterSpacing: 1,
    marginTop: 12,
    minHeight: 46,
    paddingHorizontal: 12,
  },
  codeLookupButton: {
    alignItems: 'center',
    backgroundColor: palette.purpleDark,
    borderRadius: 10,
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    marginTop: 10,
    minHeight: 44,
  },
  codeLookupButtonDisabled: { opacity: 0.65 },
  codeLookupButtonText: { color: palette.white, fontSize: 13, fontWeight: '800' },
  codeLookupError: { color: '#B23B45', fontSize: 12, lineHeight: 17, marginTop: 10 },
  codeLookupNoResults: { color: palette.muted, fontSize: 12, marginTop: 12 },
  codeLookupMatches: { gap: 10, marginTop: 14 },
  codeLookupMatchCount: { color: palette.muted, fontSize: 12, fontWeight: '700' },
  codeLookupResult: { backgroundColor: '#FBFAF8', borderColor: palette.border, borderRadius: 11, borderWidth: 1, gap: 4, padding: 12 },
  codeLookupResultHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  codeLookupTicket: { color: palette.purpleDark, flex: 1, fontSize: 13, fontWeight: '800' },
  codeLookupStatus: { borderRadius: 12, fontSize: 10, fontWeight: '800', overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 4 },
  pendingStatus: { backgroundColor: '#FFF4E5', color: '#9B5200' },
  deliveredStatus: { backgroundColor: '#E8F5E9', color: '#2E7D32' },
  notCollectedStatus: { backgroundColor: '#FFF4E5', color: '#9B5200' },
  cancelledStatus: { backgroundColor: '#FFF0F1', color: '#C2414C' },
  codeLookupCustomer: { color: palette.text, fontSize: 13, fontWeight: '700' },
  codeLookupDetail: { color: palette.muted, fontSize: 12, lineHeight: 17 },
  searchWrapper: {
    alignItems: 'center',
    backgroundColor: palette.white,
    borderColor: palette.border,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    marginBottom: 14,
    paddingHorizontal: 12,
  },
  searchIcon: { marginRight: 8 },
  searchInput: {
    color: palette.text,
    flex: 1,
    fontSize: 13,
    minHeight: 44,
  },
  clearSearch: { padding: 4 },
  tabBar: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  tabButton: {
    backgroundColor: palette.white,
    borderColor: palette.border,
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  tabButtonActive: {
    backgroundColor: palette.purpleDark,
    borderColor: palette.purpleDark,
  },
  tabText: {
    color: palette.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  tabTextActive: {
    color: palette.white,
    fontWeight: '800',
  },
  loadingContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    gap: 12,
  },
  loadingText: {
    color: palette.muted,
    fontSize: 13,
  },
  reservationsList: {
    gap: 14,
    paddingBottom: 20,
  },
  reservationCard: {
    backgroundColor: palette.white,
    borderColor: palette.border,
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    shadowColor: '#33233C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  cardHeader: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  customerInfo: { flex: 1, paddingRight: 8 },
  customerName: { color: palette.text, fontSize: 16, fontWeight: '800' },
  customerPhone: { color: palette.muted, fontSize: 12, marginTop: 2 },
  purchaseCodeLabel: { color: palette.muted, fontSize: 9, fontWeight: '800', letterSpacing: 0.6, marginTop: 7 },
  purchaseCodeValue: { color: palette.purple, fontSize: 13, fontWeight: '900', letterSpacing: 1.2, marginTop: 2 },
  purchaseCodeErrorCard: {
    backgroundColor: '#FFF4E5',
    borderColor: '#F0D8B8',
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 14,
    padding: 12,
  },
  purchaseCodeErrorText: { color: '#805000', fontSize: 12, lineHeight: 17 },
  purchaseCodeRetryButton: { alignSelf: 'flex-start', justifyContent: 'center', minHeight: 36 },
  purchaseCodeRetryText: { color: palette.purple, fontSize: 12, fontWeight: '800' },
  ticketBadge: {
    alignItems: 'center',
    backgroundColor: '#F3EAF7',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  ticketBadgeLabel: { color: palette.purple, fontSize: 9, fontWeight: '800' },
  ticketCode: { color: palette.purpleDark, fontSize: 14, fontWeight: '900' },
  productDetailRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    marginBottom: 12,
  },
  packsIndicator: {
    alignItems: 'center',
    backgroundColor: '#EEF7DB',
    borderRadius: 8,
    height: 28,
    justifyContent: 'center',
    width: 28,
  },
  packsText: { color: '#4E7743', fontSize: 12, fontWeight: '800' },
  productName: { color: palette.text, flex: 1, fontSize: 14, fontWeight: '600' },
  packsDescription: { color: palette.muted, fontSize: 11, marginTop: 3, marginLeft: 38 },
  divider: { backgroundColor: '#F0EAF2', height: 1, marginBottom: 12 },
  cardFooter: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  priceContainer: { alignItems: 'flex-end' },
  footerLabel: { color: palette.muted, fontSize: 11, marginBottom: 2 },
  footerValue: { color: palette.text, fontSize: 13, fontWeight: '700' },
  totalPrice: { color: palette.purpleDark, fontSize: 18, fontWeight: '900' },
  deliverButton: {
    alignItems: 'center',
    backgroundColor: palette.purpleDark,
    borderRadius: 11,
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    minHeight: 44,
  },
  deliverButtonText: { color: palette.white, fontSize: 13, fontWeight: '800' },
  reservationActions: { gap: 8 },
  noShowButton: {
    alignItems: 'center',
    backgroundColor: '#FFF4E5',
    borderColor: '#F0D8B8',
    borderRadius: 11,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 7,
    justifyContent: 'center',
    minHeight: 42,
    paddingHorizontal: 8,
  },
  noShowButtonText: { color: '#9B5200', fontSize: 12, fontWeight: '800' },
  deliveredBadge: {
    alignItems: 'center',
    backgroundColor: '#E8F5E9',
    borderRadius: 10,
    flexDirection: 'row',
    gap: 6,
    justifyContent: 'center',
    minHeight: 38,
  },
  deliveredBadgeText: { color: '#2E7D32', fontSize: 12, fontWeight: '800' },
  noShowBadge: {
    alignItems: 'center',
    backgroundColor: '#FFF4E5',
    borderRadius: 10,
    flexDirection: 'row',
    gap: 6,
    justifyContent: 'center',
    minHeight: 38,
  },
  noShowBadgeText: { color: '#9B5200', fontSize: 12, fontWeight: '800' },
  cancelledBadge: {
    alignItems: 'center',
    backgroundColor: '#FFF0F1',
    borderRadius: 10,
    flexDirection: 'row',
    gap: 6,
    justifyContent: 'center',
    minHeight: 38,
  },
  cancelledBadgeText: { color: '#C2414C', fontSize: 12, fontWeight: '800' },
  emptyCard: {
    alignItems: 'center',
    backgroundColor: palette.white,
    borderColor: palette.border,
    borderRadius: 20,
    borderWidth: 1,
    marginTop: 8,
    paddingHorizontal: 24,
    paddingVertical: 48,
  },
  receiptIcon: {
    alignItems: 'center',
    backgroundColor: '#F3EAF7',
    borderRadius: 18,
    height: 64,
    justifyContent: 'center',
    marginBottom: 16,
    width: 64,
  },
  emptyTitle: { color: palette.purpleDark, fontSize: 17, fontWeight: '800', textAlign: 'center' },
  emptyDescription: { color: palette.muted, fontSize: 13, lineHeight: 19, marginTop: 8, textAlign: 'center' },
  retryButton: { alignItems: 'center', backgroundColor: palette.purple, borderRadius: 10, marginTop: 14, minHeight: 40, justifyContent: 'center', paddingHorizontal: 16 },
  retryButtonText: { color: palette.white, fontSize: 12, fontWeight: '800' },
});
