/**
 * Nội dung tệp slide `so-tay-khach-san.pdf`: một chuỗi khách sạn TƯỞNG TƯỢNG.
 *
 * Bịa ra là chủ ý. Bộ luật Lao động có thể đã nằm trong dữ liệu huấn luyện, nên
 * model trả lời đúng mà không cần đọc. Tên, số và quy định ở đây thì không.
 */
export type Slide = { title: string; lines: string[] };

const BRANCHES: [string, string, string, number, number, string, string][] = [
  ["Hà Giang", "14 đường Hoa Đá", "Vừ Thị Mỷ", 2011, 38, "bếp củi ngoài trời", "xe máy phải gửi ở sân sau"],
  ["Sa Pa", "7 dốc Sương Sớm", "Lò Văn Pánh", 2009, 64, "lò sưởi ở mỗi tầng", "chăn điện chỉ phát từ tháng 11"],
  ["Lạng Sơn", "52 phố Chợ Đêm", "Hoàng Thu Cúc", 2014, 41, "phòng sấy quần áo", "hàng hoá của khách phải khai ở quầy"],
  ["Hạ Long", "3 bến Thuyền Trắng", "Đinh Công Trứ", 2006, 118, "cầu tàu riêng", "không nhận đặt tour khi có tin bão"],
  ["Cát Bà", "21 ngõ San Hô", "Bùi Hải Yến", 2016, 47, "vòi rửa cát trước sảnh", "khoá cổng biển lúc 21 giờ"],
  ["Hải Phòng", "88 phố Phượng Đỏ", "Trịnh Quang Hào", 2008, 73, "bãi xe hai tầng", "xe tải không được vào sân"],
  ["Hà Nội", "9 ngõ Lá Bàng", "Nguyễn Khánh Vy", 2003, 132, "phòng hội nghị 200 chỗ", "khách đoàn nhận phòng ở cửa phụ"],
  ["Ninh Bình", "60 đường Đá Vôi", "Phạm Văn Lữ", 2015, 55, "thuyền nan cho mượn", "trẻ em đi thuyền phải có người lớn"],
  ["Mai Châu", "2 bản Nắng Sớm", "Hà Thị Ưng", 2018, 26, "nhà sàn tập thể", "đốt lửa trại phải báo trước 1 ngày"],
  ["Thanh Hoá", "101 đường Sóng Lừng", "Lê Đình Cơ", 2012, 84, "sân bóng chuyền cát", "trả bóng trước 18 giờ"],
  ["Vinh", "36 phố Cam Vàng", "Cao Thị Lam", 2013, 58, "quầy đặc sản", "không bán chịu cho nhân viên"],
  ["Đồng Hới", "17 đường Hang Gió", "Võ Tấn Lực", 2017, 49, "kho đồ thám hiểm", "đèn đội đầu phải sạc sau khi trả"],
  ["Huế", "5 kiệt Sen Hồng", "Tôn Nữ Diệu Hiền", 2005, 91, "vườn trà", "phục vụ mặc áo dài thứ Sáu"],
  ["Đà Nẵng", "240 đường Cầu Gió", "Trương Bá Lộc", 2004, 145, "hồ bơi tầng mái", "hồ bơi đóng khi có sấm"],
  ["Hội An", "11 hẻm Đèn Lồng", "Phan Ngọc Uyển", 2007, 62, "xưởng làm đèn", "không cho mượn thang gỗ"],
  ["Tam Kỳ", "73 phố Sưa Vàng", "Huỳnh Tấn Phúc", 2019, 34, "máy giặt tự phục vụ", "máy giặt dừng nhận đồ lúc 20 giờ"],
  ["Quảng Ngãi", "28 đường Tỏi Tím", "Đỗ Minh Thư", 2020, 39, "phòng chờ tàu", "giữ hành lý miễn phí 2 ngày"],
  ["Quy Nhơn", "44 đường Ghềnh Đá", "Mai Xuân Quý", 2010, 97, "đài ngắm biển", "đài ngắm biển tối đa 25 người"],
  ["Tuy Hoà", "19 ngõ Mắt Cá", "Ngô Thị Sương", 2018, 43, "bếp hải sản", "khách mang hải sản tới nấu trả phí 60.000 đồng"],
  ["Nha Trang", "301 đường San Hô Xanh", "Lương Gia Bảo", 2002, 168, "bể nuôi san hô", "không cho khách chạm vào bể"],
  ["Phan Rang", "8 đường Nho Đen", "Chế Thị Mai", 2021, 31, "giàn nho", "khách hái nho trả theo cân"],
  ["Đà Lạt", "27 dốc Mimosa", "Đặng Thuỳ Dương", 2001, 109, "nhà kính trồng dâu", "nhà kính mở từ 8 giờ đến 16 giờ"],
  ["Buôn Ma Thuột", "66 đường Cà Phê", "Y Blăk Niê", 2012, 52, "phòng rang cà phê", "máy rang chỉ do tổ bếp vận hành"],
  ["Pleiku", "13 phố Thông Già", "Rơ Châm Hồng", 2016, 45, "sân cồng chiêng", "ngừng nhạc lúc 22 giờ"],
  ["Kon Tum", "4 đường Nhà Rông", "A Thiêu", 2019, 28, "phòng trưng bày gùi", "không chụp ảnh bằng đèn flash"],
  ["Phan Thiết", "150 đường Đồi Cát", "Tạ Kim Ngân", 2008, 121, "ván trượt cát", "ván hỏng khách đền 180.000 đồng"],
  ["Vũng Tàu", "77 đường Hải Đăng", "Lâm Chí Tài", 2005, 126, "phòng xông hơi", "xông hơi tối đa 20 phút một lượt"],
  ["Sài Gòn", "512 đường Cánh Diều", "Hồ Thanh Trúc", 2000, 204, "trung tâm điều phối", "điều phối viên trực đủ 24 giờ"],
  ["Mỹ Tho", "33 bến Xoài Cát", "Kiều Văn Đạt", 2015, 48, "vườn trái cây", "khách chỉ hái ở luống có biển xanh"],
  ["Cần Thơ", "90 bến Chợ Nổi", "Thạch Sô Phia", 2007, 88, "bến ghe máy", "ghe rời bến lúc 5 giờ 15"],
  ["Châu Đốc", "6 đường Bông Điên Điển", "Châu Kim Sa", 2014, 46, "phòng ăn chay", "bếp chay không dùng chung chảo"],
  ["Rạch Giá", "58 đường Cá Cơm", "Danh Hoài Ân", 2017, 40, "quầy vé tàu", "vé tàu không hoàn sau 17 giờ"],
  ["Phú Quốc", "200 đường Sim Tím", "Quách Tố My", 2013, 176, "bãi biển riêng", "cứu hộ trực tới 18 giờ 30"],
  ["Cà Mau", "1 đường Đước Già", "Trần Út Nhỏ", 2021, 29, "cầu gỗ xuyên rừng", "cầu gỗ tối đa 12 người một lượt"],
];

const RULES: Slide[] = [
  ["Nhận phòng và trả phòng", "Khách nhận phòng từ 14 giờ, trả phòng trước 11 giờ 30.", "Trả trễ tới 15 giờ thu thêm 40% giá phòng, sau 15 giờ thu trọn một đêm.", "Khách VIP hạng Ngọc được trả trễ tới 16 giờ mà không mất phí."],
  ["Đặt cọc", "Phòng thường cọc 25% ngay khi đặt, dịp lễ cọc 60%.", "Huỷ trước 72 giờ được hoàn đủ cọc. Huỷ trong vòng 72 giờ mất một nửa.", "Tiền hoàn về tài khoản khách trong 6 ngày làm việc."],
  ["Đồ khách bỏ quên", "Ghi vào sổ màu cam, dán nhãn số phòng và ngày tìm thấy.", "Đồ thường giữ 45 ngày. Giấy tờ tuỳ thân giữ 120 ngày rồi nộp công an phường.", "Đồ ăn bỏ ngay trong ngày, không cất tủ lạnh nhân viên."],
  ["Vật nuôi", "Chỉ nhận chó mèo dưới 9 kg, phụ thu 150.000 đồng mỗi đêm.", "Vật nuôi không được vào nhà ăn và hồ bơi.", "Phòng có vật nuôi phải khử mùi 3 giờ trước khi giao khách mới."],
  ["Mất điện", "Máy phát tự chạy sau 40 giây. Quá 2 phút chưa có điện thì gọi tổ kỹ thuật, máy lẻ 119.", "Lễ tân cầm đèn pin kiểm tra thang máy trước tiên.", "Không thắp nến trong phòng khách."],
  ["Khách bị kẹt thang máy", "Bấm chuông vàng, nói chuyện với khách liên tục, không tự cạy cửa.", "Đội cứu hộ thang máy phải tới trong 25 phút.", "Sau sự cố tặng khách một suất ăn sáng và ghi biên bản mẫu TM-07."],
  ["Báo cháy", "Hai hồi chuông ngắn là kiểm tra, một hồi dài là sơ tán thật.", "Điểm tập trung là bãi xe phía sau, tổ trưởng điểm danh bằng danh sách in lúc 18 giờ hằng ngày.", "Diễn tập vào thứ Tư đầu tiên của tháng 3 và tháng 9."],
  ["Khách ốm trong đêm", "Gọi y tá trực, máy lẻ 135, rồi mới gọi quản lý ca.", "Nhân viên không tự đưa thuốc cho khách, kể cả thuốc cảm.", "Tủ sơ cứu đặt sau quầy lễ tân, kiểm tra vào ngày 10 hằng tháng."],
  ["Phàn nàn của khách", "Xin lỗi trước, hỏi sau. Trả lời khách trong 12 phút.", "Lễ tân được tự quyết tặng quà tới 300.000 đồng, trên mức đó hỏi quản lý.", "Mọi phàn nàn ghi vào hệ thống Chim Sẻ trước khi hết ca."],
  ["Đồng phục", "Lễ tân áo xanh rêu, buồng phòng áo xám, bếp áo trắng khăn đỏ.", "Mỗi người nhận 3 bộ, đổi mới sau 14 tháng.", "Mất thẻ tên nộp 45.000 đồng để làm lại."],
  ["Ca làm việc", "Ca sáng 6 giờ đến 14 giờ, ca chiều 14 giờ đến 22 giờ, ca đêm 22 giờ đến 6 giờ.", "Bàn giao ca mất 15 phút và được tính công.", "Đổi ca phải nhắn trưởng nhóm trước 36 giờ."],
  ["Phụ cấp", "Ca đêm thêm 95.000 đồng một ca. Ngày Tết thêm 420.000 đồng một ngày.", "Nói được hai ngoại ngữ thêm 700.000 đồng một tháng.", "Phụ cấp trả cùng lương vào ngày 8."],
  ["Nghỉ phép nội bộ", "Đơn nghỉ trên 3 ngày gửi trước 20 ngày.", "Mỗi tổ không quá 2 người nghỉ cùng lúc.", "Tuần từ 24 tháng 12 đến 2 tháng 1 không duyệt nghỉ phép."],
  ["Dọn phòng", "Phòng thường 28 phút, phòng gia đình 45 phút.", "Thay ga khi khách trả phòng hoặc sau mỗi 3 đêm.", "Khăn dùng rồi bỏ túi xanh, khăn dính máu bỏ túi đỏ."],
  ["Minibar", "Kiểm tra lúc 10 giờ. Nước suối và trà miễn phí.", "Đồ uống có cồn chỉ bỏ vào tủ khi khách yêu cầu.", "Thiếu món nào ghi phiếu hồng, chênh lệch trên 200.000 đồng báo kế toán."],
  ["Giặt ủi", "Nhận đồ trước 9 giờ trả trong ngày. Giặt gấp trong 4 giờ thu gấp đôi.", "Áo lụa và áo dài giặt tay, không cho vào máy sấy.", "Làm hỏng đồ khách đền tối đa 8 lần tiền giặt."],
  ["Bữa sáng", "Phục vụ từ 6 giờ 15 đến 9 giờ 45, cuối tuần thêm 30 phút.", "Trẻ dưới 1,2 mét ăn miễn phí.", "Khách đi sớm được chuẩn bị hộp mang theo, báo bếp trước 21 giờ hôm trước."],
  ["Dị ứng thức ăn", "Món có đậu phộng cắm cờ vàng, món có hải sản cắm cờ xanh dương.", "Khách báo dị ứng thì bếp trưởng tự tay làm món đó.", "Không đoán thành phần: không chắc thì trả lời là không chắc."],
  ["Hồ bơi", "Mở từ 6 giờ đến 19 giờ 30, có cứu hộ từ 8 giờ.", "Đo clo hai lần một ngày, giữ trong khoảng 1 đến 3 ppm.", "Trẻ dưới 10 tuổi phải có người lớn đi cùng."],
  ["Bãi xe", "Mỗi phòng được gửi miễn phí 1 ô tô hoặc 2 xe máy.", "Vé xe mất thu 70.000 đồng và chụp ảnh giấy tờ xe.", "Xe điện sạc ở cột số 4 và số 5, tắt sạc lúc 23 giờ."],
  ["Thanh toán", "Nhận tiền mặt, thẻ và chuyển khoản. Không nhận ngoại tệ.", "Hoá đơn trên 20 triệu đồng phải chuyển khoản.", "Tiền giả thì giữ lại, lập biên bản, không trả cho khách."],
  ["Xuất hoá đơn", "Xuất trong ngày khách trả phòng.", "Sửa tên công ty chỉ làm được trong 5 ngày.", "Kế toán giữ bản lưu 10 năm ở kho tầng hầm."],
  ["Bảo mật thông tin khách", "Không đọc to số phòng ở quầy, ghi ra thẻ rồi đưa khách.", "Người ngoài hỏi về khách thì chỉ nhận lời nhắn.", "Dữ liệu camera giữ 35 ngày rồi tự xoá."],
  ["Mạng wifi", "Mật khẩu đổi vào ngày 1 hằng tháng, in ở mặt sau thẻ phòng.", "Mỗi phòng tối đa 6 thiết bị.", "Phòng họp dùng mạng riêng tên SaoMai-Hop."],
  ["Khách quen", "Hạng Đồng từ 5 đêm, hạng Bạc từ 15 đêm, hạng Ngọc từ 40 đêm một năm.", "Hạng Bạc giảm 8%, hạng Ngọc giảm 17%.", "Điểm hết hạn sau 26 tháng không ở."],
  ["Khách đoàn", "Từ 12 phòng trở lên tính là đoàn, tặng 1 phòng cho mỗi 18 phòng.", "Trưởng đoàn gửi danh sách trước 4 ngày.", "Đoàn ăn tối phải chốt thực đơn trước 48 giờ."],
  ["Tiệc cưới", "Sảnh lớn 320 khách, sảnh nhỏ 140 khách.", "Đặt trước ít nhất 75 ngày, cọc 30 triệu đồng.", "Nhạc sống dừng lúc 21 giờ 30."],
  ["Tiết kiệm nước", "Khách treo khăn lên giá là muốn dùng lại.", "Nước mưa trong bể ngầm dùng để tưới cây.", "Chi nhánh giảm 10% nước so với năm trước được thưởng 15 triệu đồng."],
  ["Rác và tái chế", "Thùng xanh cho đồ hữu cơ, thùng trắng cho giấy, thùng cam cho pin.", "Xe gom rác tới lúc 4 giờ 30.", "Pin và bóng đèn hỏng gửi về Sài Gòn mỗi quý."],
  ["Thiết bị hỏng", "Báo qua hệ thống Chim Sẻ kèm ảnh.", "Điều hoà sửa trong 3 giờ, không xong thì đổi phòng cho khách.", "Thiết bị sửa quá 4 lần trong năm thì thay mới."],
  ["Đào tạo nhân viên mới", "Tuần đầu đi theo người hướng dẫn, tuần hai làm có giám sát.", "Bài kiểm tra cuối gồm 32 câu, đạt từ 26 câu.", "Người hướng dẫn được thưởng 550.000 đồng mỗi học viên đạt."],
  ["Khen thưởng", "Ngôi sao tháng được 1,2 triệu đồng và một ngày nghỉ.", "Khách nhắc tên trong thư khen thì cộng 2 điểm.", "Đủ 24 điểm được đi học ở Đà Lạt."],
  ["Kỷ luật nội bộ", "Đi trễ quá 10 phút ba lần một tháng thì nhắc nhở bằng văn bản.", "Tự ý vào phòng khách khi không có phiếu là lỗi nặng nhất.", "Khiếu nại gửi hộp thư gỗ ở phòng nhân sự, trả lời trong 9 ngày."],
  ["Kiểm kê", "Kho bếp kiểm kê thứ Hai, kho buồng phòng kiểm kê ngày 25.", "Lệch dưới 1,5% là chấp nhận được.", "Người kiểm kê không được là người giữ kho."],
  ["Mùa mưa bão", "Có tin bão cấp 8 thì chằng cửa kính và dừng nhận khách mới.", "Mỗi chi nhánh dự trữ nước và mì cho 3 ngày.", "Quản lý gửi báo cáo về Sài Gòn mỗi 6 giờ."],
  ["Liên lạc khẩn", "Trung tâm điều phối Sài Gòn, máy lẻ 100, trực 24 giờ.", "Không gọi được trong 5 phút thì gọi quản lý vùng.", "Mật hiệu khi có trộm là hỏi mượn cây dù màu tím."],
].map(([title, ...lines]) => ({ title, lines }));

const ROOMS: [string, number, number, string, string][] = [
  ["Mây", 18, 520, "giường đôi 1,6 mét", "cửa sổ nhìn ra hành lang"],
  ["Suối", 22, 640, "hai giường đơn", "vòi sen, không có bồn tắm"],
  ["Trăng", 26, 790, "giường đôi 1,8 mét", "ban công nhỏ"],
  ["Rừng", 30, 880, "giường đôi và ghế ngủ", "sàn gỗ, cấm mang giày"],
  ["Biển", 32, 1050, "giường đôi 2 mét", "cửa kính hướng biển"],
  ["Gió", 24, 710, "giường tầng cho 4 người", "phòng tắm chung"],
  ["Đồng Quê", 36, 960, "hai giường đôi", "có bếp nhỏ"],
  ["Nắng", 28, 830, "giường đôi 1,8 mét", "giếng trời"],
  ["Hoa Sữa", 34, 1120, "giường đôi 2 mét", "bồn tắm gỗ"],
  ["Ngọc Lan", 42, 1480, "giường đôi 2 mét", "phòng khách riêng"],
  ["Gia Đình", 48, 1650, "ba giường", "có cũi cho em bé"],
  ["Tổng Thống", 95, 6900, "giường đôi 2,2 mét", "quản gia riêng"],
];

const PICK = {
  market: ["chợ Lá Dong", "chợ Bến Cũ", "chợ Gạch Đỏ", "chợ Hàng Rổ", "chợ Sương Mai", "chợ Cây Khế", "chợ Vòm Đá"],
  dish: ["bánh tráng nướng", "cháo hến", "bún riêu cua", "xôi lá cẩm", "bánh xèo tôm", "phở trộn", "canh chua cá", "bánh căn trứng", "gỏi cuốn chay"],
  supplier: ["Hợp tác xã Rau Đồi Gió", "Lò bánh Mười Hai Tay", "Cửa hàng gạo Bà Tư", "Xưởng chăn ga Mây Trắng", "Đại lý nước Suối Nguồn"],
  day: ["thứ Hai", "thứ Ba", "thứ Tư", "thứ Năm", "thứ Sáu"],
  transport: ["xe buýt nhanh", "xe điện mười chỗ", "xe đạp thuê", "xe trung chuyển của khách sạn"],
};

/** Các bước nhảy khác nhau để không có hai chi nhánh trùng cả đoạn. */
const pick = (list: string[], index: number, step: number) => list[(index * step + 1) % list.length];

function branchDetails(city: string, index: number): [string[], string[]] {
  return [
    [
      `Từ bến xe tới khách sạn ${4 + ((index * 13) % 29)} km, đi bằng ${pick(PICK.transport, index, 3)} hết khoảng ${10 + ((index * 17) % 47)} phút. Khách đi sớm hỏi đường thì đưa bản đồ giấy, đừng chỉ miệng.`,
      `Nơi mua quà gần nhất là ${pick(PICK.market, index, 3)}, mở tới ${17 + (index % 5)} giờ. Món nên giới thiệu ở ${city} là ${pick(PICK.dish, index, 4)}, giá quanh ${25 + ((index * 11) % 50)}.000 đồng một phần.`,
      `Tổ lễ tân có ${4 + ((index * 5) % 9)} người, tổ buồng phòng có ${6 + ((index * 7) % 17)} người, tổ bếp có ${3 + ((index * 3) % 8)} người. Thiếu người thì mượn chi nhánh gần nhất, không thuê ngoài.`,
    ],
    [
      `Hàng của ${pick(PICK.supplier, index, 2)} giao vào ${pick(PICK.day, index, 2)}, trước ${6 + (index % 4)} giờ sáng. Người nhận hàng đếm đủ số lượng rồi mới ký, thiếu thì ghi ngay lên phiếu giao.`,
      `Họp chi nhánh vào ${pick(PICK.day, index, 3)} hằng tuần, dài không quá ${20 + ((index * 5) % 25)} phút. Biên bản họp gửi về Sài Gòn trong ngày, kèm số phòng trống của tuần kế tiếp.`,
      `Mùa đông khách ở ${city} bắt đầu từ tháng ${1 + ((index * 5) % 12)}. Trước mùa đó phải sơn lại hành lang, thay bóng đèn và kiểm tra khoá của toàn bộ phòng.`,
      `Năm ngoái chi nhánh ${city} được khách chấm ${(7.6 + ((index * 7) % 21) / 10).toFixed(1).replace(".", ",")} điểm, bị trừ điểm nhiều nhất ở mục ${["tiếng ồn", "thời gian chờ", "nước nóng", "bữa sáng"][index % 4]}.`,
    ],
  ];
}

export function hotelSlides(): Slide[] {
  return [
    { title: "Sổ tay nhân viên Khách sạn Sao Mai", lines: ["Tài liệu nội bộ, bản năm 2026.", "Phần 1: Quy định chung. Phần 2: Loại phòng. Phần 3: Danh bạ chi nhánh."] },
    ...RULES,
    ...ROOMS.map(([name, area, price, bed, note]) => ({
      title: `Loại phòng ${name}`,
      lines: [
        `Diện tích ${area} mét vuông, giá niêm yết ${price}.000 đồng một đêm.`,
        `Trong phòng: ${bed}, ${note}.`,
        `Khi giới thiệu phòng ${name}, nói diện tích và điểm riêng trước, nói giá sau cùng.`,
      ],
    })),
    ...BRANCHES.flatMap(([city, address, manager, year, rooms, feature, rule], index) => [
      {
        title: `Chi nhánh ${city}`,
        lines: [
          `Địa chỉ: ${address}. Mở cửa năm ${year}, có ${rooms} phòng.`,
          `Quản lý: ${manager}, máy lẻ ${210 + index * 7}.`,
          `Khách hay hỏi về ${feature}, nhân viên mới phải biết chỉ đường tới đó.`,
          ...branchDetails(city, index)[0],
        ],
      },
      {
        title: `Lưu ý riêng ở ${city}`,
        lines: [
          `Điểm riêng của chi nhánh là ${feature}.`,
          `Quy định riêng: ${rule}.`,
          `Có việc phát sinh ngoài sổ tay thì gọi máy lẻ ${210 + index * 7} gặp quản lý chi nhánh ${city} trước khi tự quyết.`,
          ...branchDetails(city, index)[1],
        ],
      },
    ]),
  ];
}
