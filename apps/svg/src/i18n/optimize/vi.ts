// SPDX-License-Identifier: Apache-2.0
import type { OptimizeKey } from './en'

export default {
  'export.optimize.notice':
    'Bản SVG thuần gọn nhẹ cho web. Khi mở lại tệp, bạn sẽ mất dòng thời gian, xương và tên lớp.',
  'export.optimize.precision': 'Độ chính xác',
  'export.optimize.precisionHint':
    'Số chữ số thập phân giữ lại trong tọa độ và kích thước. Giữ ít chữ số giúp tệp nhỏ hơn, nhưng quá ít sẽ làm các điểm lệch rõ rệt.',
  'export.optimize.transformPrecision': 'Độ chính xác của phép biến đổi',
  'export.optimize.transformPrecisionHint':
    'Số chữ số thập phân giữ lại trong các phép biến đổi và ma trận của đường dẫn.',
  'export.optimize.multipass': 'Tối ưu nhiều lượt',
  'export.optimize.multipassHint':
    'Chạy lại trình tối ưu hóa cho đến khi kích thước tệp không giảm thêm.',
  'export.optimize.pretty': 'Định dạng dễ đọc',
  'export.optimize.prettyHint': 'Thụt lề markup để dễ đọc hơn, làm tăng kích thước tệp.',
  'export.optimize.indent': 'Độ thụt lề',
  'export.optimize.advanced': 'Nâng cao',
  'export.optimize.reset': 'Khôi phục mặc định',
  'export.optimize.info': 'Thông tin về {option}',
  'export.optimize.group.document': 'Tài liệu',
  'export.optimize.group.ids': 'ID',
  'export.optimize.group.numbers': 'Số và đường dẫn',
  'export.optimize.group.colours': 'Màu sắc',
  'export.optimize.group.styles': 'Kiểu',
  'export.optimize.group.structure': 'Cấu trúc',
  'export.optimize.group.attributes': 'Thuộc tính',
  'export.optimize.plugin.removeDoctype': 'Bỏ khai báo kiểu tài liệu',
  'export.optimize.plugin.removeDoctypeHint': 'Bỏ dòng <!DOCTYPE> vì SVG không cần dòng này.',
  'export.optimize.plugin.removeXMLProcInst': 'Bỏ khai báo XML',
  'export.optimize.plugin.removeXMLProcInstHint': 'Bỏ dòng <?xml …?> ở đầu tệp.',
  'export.optimize.plugin.removeComments': 'Bỏ chú thích',
  'export.optimize.plugin.removeCommentsHint': 'Bỏ <!-- comments -->.',
  'export.optimize.plugin.removeMetadata': 'Bỏ siêu dữ liệu',
  'export.optimize.plugin.removeMetadataHint':
    'Bỏ các phần tử <metadata> chứa thông tin tác giả và giấy phép.',
  'export.optimize.plugin.removeEditorsNSData': 'Bỏ dữ liệu riêng của trình chỉnh sửa',
  'export.optimize.plugin.removeEditorsNSDataHint':
    'Bỏ các thuộc tính và phần tử mà Inkscape, Illustrator và các trình chỉnh sửa khác thêm vào để dùng riêng.',
  'export.optimize.plugin.removeTitle': 'Bỏ tiêu đề',
  'export.optimize.plugin.removeTitleHint':
    'Bỏ <title> mà trình đọc màn hình và chú giải công cụ sử dụng. Giữ tiêu đề này để hình ảnh dễ tiếp cận.',
  'export.optimize.plugin.removeDesc': 'Bỏ mô tả trống',
  'export.optimize.plugin.removeDescHint':
    'Bỏ các phần tử <desc> trống hoặc chỉ ghi tên ứng dụng đã tạo tệp.',
  'export.optimize.plugin.removeDimensions': 'Bỏ chiều rộng và chiều cao',
  'export.optimize.plugin.removeDimensionsHint':
    'Bỏ chiều rộng và chiều cao, giữ viewBox để hình ảnh co giãn theo khung chứa.',
  'export.optimize.plugin.removeViewBox': 'Bỏ viewBox',
  'export.optimize.plugin.removeViewBoxHint':
    'Bỏ viewBox khi nó khớp với chiều rộng và chiều cao. Hình ảnh sẽ không còn co giãn được.',
  'export.optimize.plugin.cleanupIds': 'Rút gọn ID',
  'export.optimize.plugin.cleanupIdsHint':
    'Rút gọn ID và bỏ ID không dùng. Giữ nguyên các ID mà stylesheet hoặc script có thể dùng.',
  'export.optimize.plugin.cleanupNumericValues': 'Làm tròn số',
  'export.optimize.plugin.cleanupNumericValuesHint':
    'Làm tròn số theo độ chính xác đã chọn và bỏ các đơn vị mặc định như px.',
  'export.optimize.plugin.cleanupListOfValues': 'Làm tròn số trong danh sách',
  'export.optimize.plugin.cleanupListOfValuesHint':
    'Làm tròn cả các số trong danh sách, như tọa độ điểm, viewBox và độ dài nét đứt.',
  'export.optimize.plugin.convertPathData': 'Rút gọn dữ liệu đường dẫn',
  'export.optimize.plugin.convertPathDataHint':
    'Ghi dữ liệu đường dẫn bằng lệnh tương đối và lệnh ngắn hơn. Các số được làm tròn theo độ chính xác đã chọn.',
  'export.optimize.plugin.convertTransform': 'Rút gọn phép biến đổi',
  'export.optimize.plugin.convertTransformHint': 'Gộp và rút gọn các danh sách phép biến đổi.',
  'export.optimize.plugin.convertShapeToPath': 'Chuyển hình thành đường dẫn',
  'export.optimize.plugin.convertShapeToPathHint':
    'Chuyển hình chữ nhật, đường thẳng và đa giác thành đường dẫn. Mặc định tắt vì hình có hoạt ảnh sẽ ngừng chuyển động.',
  'export.optimize.plugin.convertEllipseToCircle': 'Chuyển elip thành hình tròn',
  'export.optimize.plugin.convertEllipseToCircleHint':
    'Chuyển hình elip có hai bán kính bằng nhau thành hình tròn.',
  'export.optimize.plugin.mergePaths': 'Gộp đường dẫn',
  'export.optimize.plugin.mergePathsHint':
    'Gộp các đường dẫn liền kề có cùng cách hiển thị thành một đường dẫn.',
  'export.optimize.plugin.convertColors': 'Rút gọn mã màu',
  'export.optimize.plugin.convertColorsHint': 'Ghi mã màu ở dạng ngắn nhất, ví dụ #f00.',
  'export.optimize.plugin.convertOneStopGradients': 'Đổi gradient một điểm dừng thành màu',
  'export.optimize.plugin.convertOneStopGradientsHint':
    'Thay gradient có một điểm dừng bằng màu của điểm đó.',
  'export.optimize.plugin.mergeStyles': 'Gộp phần tử kiểu',
  'export.optimize.plugin.mergeStylesHint': 'Gộp nhiều phần tử <style> thành một.',
  'export.optimize.plugin.inlineStyles': 'Chuyển kiểu vào phần tử',
  'export.optimize.plugin.inlineStylesHint':
    'Chuyển quy tắc CSS chỉ áp dụng cho một phần tử vào thuộc tính style của phần tử đó. Mặc định tắt vì bản vẽ có thể hiển thị khác đi.',
  'export.optimize.plugin.minifyStyles': 'Rút gọn mã kiểu',
  'export.optimize.plugin.minifyStylesHint':
    'Rút gọn CSS trong các phần tử <style> và thuộc tính style. Giữ nguyên hoạt ảnh.',
  'export.optimize.plugin.convertStyleToAttrs': 'Chuyển kiểu thành thuộc tính',
  'export.optimize.plugin.convertStyleToAttrsHint':
    'Ghi các đặc tính kiểu dưới dạng thuộc tính phần tử nếu cách này ngắn hơn.',
  'export.optimize.plugin.collapseGroups': 'Thu gọn nhóm',
  'export.optimize.plugin.collapseGroupsHint':
    'Bỏ các nhóm không có tác dụng. Mặc định tắt vì thao tác này làm hỏng hoạt ảnh của nhân vật dùng xương.',
  'export.optimize.plugin.moveElemsAttrsToGroup': 'Chuyển thuộc tính chung lên nhóm',
  'export.optimize.plugin.moveElemsAttrsToGroupHint':
    'Chuyển các thuộc tính giống nhau ở mọi phần tử con lên nhóm chứa chúng.',
  'export.optimize.plugin.moveGroupAttrsToElems': 'Chuyển phép biến đổi xuống phần tử con',
  'export.optimize.plugin.moveGroupAttrsToElemsHint':
    'Chuyển phép biến đổi của nhóm xuống các đường dẫn trong nhóm.',
  'export.optimize.plugin.removeHiddenElems': 'Bỏ phần tử ẩn',
  'export.optimize.plugin.removeHiddenElemsHint':
    'Bỏ các phần tử không hiển thị. Mặc định tắt vì tùy chọn này cũng bỏ những hình ban đầu ẩn rồi hiện dần.',
  'export.optimize.plugin.removeEmptyContainers': 'Bỏ nhóm trống',
  'export.optimize.plugin.removeEmptyContainersHint':
    'Bỏ các nhóm và phần tử chứa khác không có nội dung.',
  'export.optimize.plugin.removeUselessDefs': 'Bỏ định nghĩa không dùng',
  'export.optimize.plugin.removeUselessDefsHint':
    'Bỏ gradient, họa tiết và các định nghĩa khác không được dùng.',
  'export.optimize.plugin.removeEmptyText': 'Bỏ văn bản trống',
  'export.optimize.plugin.removeEmptyTextHint': 'Bỏ các phần tử văn bản không có nội dung.',
  'export.optimize.plugin.sortDefsChildren': 'Sắp xếp định nghĩa',
  'export.optimize.plugin.sortDefsChildrenHint': 'Sắp xếp các định nghĩa để nén tệp hiệu quả hơn.',
  'export.optimize.plugin.cleanupAttrs': 'Dọn khoảng trắng trong thuộc tính',
  'export.optimize.plugin.cleanupAttrsHint':
    'Bỏ dấu xuống dòng và khoảng trắng thừa trong giá trị thuộc tính.',
  'export.optimize.plugin.removeDeprecatedAttrs': 'Bỏ thuộc tính lỗi thời',
  'export.optimize.plugin.removeDeprecatedAttrsHint':
    'Bỏ các thuộc tính mà SVG không còn định nghĩa nếu chúng không có tác dụng.',
  'export.optimize.plugin.removeUnknownsAndDefaults': 'Bỏ thuộc tính không xác định và mặc định',
  'export.optimize.plugin.removeUnknownsAndDefaultsHint':
    'Bỏ các thuộc tính SVG không nhận diện và các thuộc tính có giá trị mặc định.',
  'export.optimize.plugin.removeNonInheritableGroupAttrs': 'Bỏ thuộc tính nhóm thừa',
  'export.optimize.plugin.removeNonInheritableGroupAttrsHint':
    'Bỏ các thuộc tính nhóm mà phần tử con không thể kế thừa.',
  'export.optimize.plugin.removeUselessStrokeAndFill': 'Bỏ nét viền và màu tô thừa',
  'export.optimize.plugin.removeUselessStrokeAndFillHint':
    'Bỏ các thiết lập nét viền và màu tô không hiển thị gì.',
  'export.optimize.plugin.cleanupEnableBackground': 'Bỏ enable-background',
  'export.optimize.plugin.cleanupEnableBackgroundHint':
    'Bỏ thuộc tính cũ enable-background ở những nơi không có bộ lọc nào cần đến.',
  'export.optimize.plugin.removeEmptyAttrs': 'Bỏ thuộc tính trống',
  'export.optimize.plugin.removeEmptyAttrsHint': 'Bỏ các thuộc tính có giá trị trống.',
  'export.optimize.plugin.removeUnusedNS': 'Bỏ không gian tên không dùng',
  'export.optimize.plugin.removeUnusedNSHint': 'Bỏ các khai báo không gian tên không được dùng.',
  'export.optimize.plugin.sortAttrs': 'Sắp xếp thuộc tính',
  'export.optimize.plugin.sortAttrsHint':
    'Ghi thuộc tính theo thứ tự cố định để nén tệp hiệu quả hơn.',
  'export.optimize.plugin.removeXlink': 'Dùng href thay cho xlink:href',
  'export.optimize.plugin.removeXlinkHint':
    'Ghi liên kết bằng href, được các trình duyệt hiện nay hỗ trợ. Trình xem rất cũ cần xlink:href.',
} satisfies Record<OptimizeKey, string>
